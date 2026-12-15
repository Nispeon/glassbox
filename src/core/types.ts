export type ElementLocator =
  | { by: 'role'; role: string; name?: string; exact?: boolean }
  | { by: 'text'; text: string; exact?: boolean }
  | { by: 'label'; label: string; exact?: boolean }
  | { by: 'placeholder'; placeholder: string; exact?: boolean }
  | { by: 'testId'; testId: string }
  | { by: 'css'; selector: string };

export interface StepHighlightSpec {
  locator: ElementLocator;
  label?: string;
}

export type StepAction =
  | { type: 'goto'; url: string }
  | { type: 'click'; locator: ElementLocator }
  | { type: 'fill'; locator: ElementLocator; value: string }
  | { type: 'select'; locator: ElementLocator; value: string }
  | { type: 'press'; locator?: ElementLocator; key: string }
  | { type: 'wait'; ms?: number; locator?: ElementLocator }
  | {
      type: 'assert';
      locator: ElementLocator;
      state?: 'visible' | 'hidden';
      textContains?: string;
    }
  | {
      type: 'highlight';
      locator: ElementLocator;
      label?: string;
    };

export type DiagramLayer = 'browser' | 'api' | 'service' | 'db' | 'external';

export interface DiagramNodeSpec {
  id: string;
  label: string;
  layer: DiagramLayer;
  note?: string;
  fileRef?: string;
}

export interface DiagramEdgeSpec {
  id: string;
  from: string;
  to: string;
  label?: string;
}

export interface DiagramSpec {
  title?: string;
  nodes: DiagramNodeSpec[];
  edges: DiagramEdgeSpec[];
}

export interface DiagramActivePath {
  activeNodes: string[];
  activeEdges: string[];
}

export interface PositionedDiagramNode extends DiagramNodeSpec {
  position: { x: number; y: number };
  width: number;
  height: number;
  active: boolean;
}

export interface PositionedDiagramEdge extends DiagramEdgeSpec {
  animated: boolean;
  active: boolean;
}

export interface DiagramLayout {
  title?: string;
  nodes: PositionedDiagramNode[];
  edges: PositionedDiagramEdge[];
  width: number;
  height: number;
}

export interface CodePointer {
  file: string;
  lines?: string;
  summary: string;
  snippet?: string;
}

export interface WalkthroughStepSpec {
  id: string;
  title: string;
  headline: string;
  action: StepAction;
  spotlightLabel?: string;
  highlights?: StepHighlightSpec[];
  explanation?: string;
  backendSummary?: string;
  codePointers?: CodePointer[];
  activePath?: DiagramActivePath;
  diagram?: DiagramSpec;
}

export interface WalkthroughPlan {
  title: string;
  summary?: string;
  baseUrl: string;
  repoPath?: string;
  prRef?: string;
  diagram?: DiagramSpec;
  steps: WalkthroughStepSpec[];
}

export interface NetworkCapture {
  id: string;
  method: string;
  url: string;
  resourceType: string;
  status?: number;
  durationMs?: number;
  requestHeaders?: Record<string, string>;
  requestBody?: string;
  responseHeaders?: Record<string, string>;
  responseBody?: string;
  errorText?: string;
  timestamp: number;
}

export interface WebSocketCapture {
  id: string;
  url: string;
  direction: 'sent' | 'received';
  payload: string;
  timestamp: number;
}

export interface ConsoleCapture {
  level: 'log' | 'info' | 'warn' | 'error';
  text: string;
  timestamp: number;
}

export interface StepSnapshot {
  stepId: string;
  stepIndex: number;
  url: string;
  screenshotDataUrl?: string;
  domSummary?: string;
  network: NetworkCapture[];
  webSockets: WebSocketCapture[];
  consoleLogs: ConsoleCapture[];
  capturedAt: number;
}

export interface ChatMessage {
  id: string;
  sender: 'user' | 'agent' | 'system';
  text: string;
  stepIndex?: number;
  timestamp: number;
}

export type StepRuntimeStatus = 'pending' | 'running' | 'paused' | 'failed';

export interface StepRuntimeState {
  spec: WalkthroughStepSpec;
  status: StepRuntimeStatus;
  error?: string;
  snapshot?: StepSnapshot;
}

export type PlanEditOp =
  | { op: 'add_step'; step: WalkthroughStepSpec; atIndex?: number }
  | { op: 'update_step'; stepId: string; patch: Partial<Omit<WalkthroughStepSpec, 'id'>> }
  | { op: 'remove_step'; stepId: string }
  | { op: 'reorder_steps'; stepIds: string[] }
  | { op: 'set_diagram'; diagram: DiagramSpec }
  | { op: 'update_meta'; title?: string; summary?: string; baseUrl?: string };

export type AgentConnectionState = 'connected' | 'waiting' | 'paused' | 'ended';

export interface WalkthroughSessionState {
  sessionId: string;
  plan: WalkthroughPlan;
  steps: StepRuntimeState[];
  currentStepIndex: number;
  viewingSnapshotIndex: number | null;
  agentState: AgentConnectionState;
  chat: ChatMessage[];
  liveUrl: string;
  createdAt: number;
  updatedAt: number;
}

export interface UserEventContext {
  currentStepIndex: number;
  currentStepTitle?: string;
  liveUrl: string;
  recentNetwork: NetworkCapture[];
  recentWebSockets: WebSocketCapture[];
  recentConsole: ConsoleCapture[];
  lastError?: string;
}

export interface UserEventResult {
  status: 'message' | 'still_waiting' | 'idle_paused' | 'ended';
  message?: ChatMessage;
  context?: UserEventContext;
  hint?: string;
}

export interface BrowserCaptureBundle {
  network: NetworkCapture[];
  webSockets: WebSocketCapture[];
  consoleLogs: ConsoleCapture[];
}

export interface BrowserDriver {
  goto(url: string): Promise<void>;
  performAction(action: StepAction, opts?: { spotlightLabel?: string }): Promise<void>;
  highlight(locator: ElementLocator, label?: string, opts?: { append?: boolean }): Promise<void>;
  highlightMany(targets: StepHighlightSpec[]): Promise<void>;
  clearHighlight(): Promise<void>;
  getCurrentUrl(): Promise<string>;
  captureScreenshot(): Promise<string | undefined>;
  captureDomSnapshot(): Promise<string>;
  beginStepCapture(): Promise<void>;
  endStepCapture(): Promise<BrowserCaptureBundle>;
  resetSession(): Promise<void>;
}

export interface Clock {
  now(): number;
  setTimeout(fn: () => void, ms: number): ReturnType<typeof setTimeout>;
  clearTimeout(id: ReturnType<typeof setTimeout>): void;
}

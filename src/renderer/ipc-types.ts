import type { ChatMessage, WalkthroughSessionState } from '../core/types.js';
import type {
  LaunchedPrSession,
  ProjectLauncherConfig,
  RemotePrSummary,
} from '../launcher/index.js';

export interface BrowserViewportBounds {
  x: number;
  y: number;
  width: number;
  height: number;
  visible: boolean;
}

export type CodeWalkthroughExportFormat = 'markdown' | 'html';

export interface CodeWalkthroughExportResult {
  filename: string;
  content: string;
  savedPath?: string;
}

export interface GlassboxApi {
  getActiveSession(): Promise<WalkthroughSessionState | null>;
  onSessionUpdate(cb: (state: WalkthroughSessionState) => void): () => void;
  runNextStep(sessionId: string): Promise<WalkthroughSessionState>;
  runStep(sessionId: string, index: number): Promise<WalkthroughSessionState>;
  replayFromStart(
    sessionId: string,
    opts?: { resetBrowserSession?: boolean },
  ): Promise<WalkthroughSessionState>;
  selectSnapshot(sessionId: string, stepIndex: number): Promise<WalkthroughSessionState>;
  returnToLive(sessionId: string): Promise<WalkthroughSessionState>;
  selectCodeStop(sessionId: string, index: number): Promise<WalkthroughSessionState>;
  toggleCodeStopReviewed(sessionId: string, stopId: string): Promise<WalkthroughSessionState>;
  exportCodeWalkthrough(
    sessionId: string,
    format: CodeWalkthroughExportFormat,
  ): Promise<CodeWalkthroughExportResult>;
  postUserMessage(sessionId: string, text: string): Promise<ChatMessage>;
  sendStepErrorToAgent(sessionId: string, stepIndex: number): Promise<ChatMessage>;
  endSession(sessionId: string): Promise<WalkthroughSessionState>;
  resetBrowserSession(): Promise<void>;
  navigateBrowser(url: string): Promise<void>;
  setBrowserBounds(bounds: BrowserViewportBounds): Promise<void>;
  listProjects(): Promise<ProjectLauncherConfig[]>;
  upsertProject(project: ProjectLauncherConfig): Promise<ProjectLauncherConfig[]>;
  removeProject(projectId: string): Promise<ProjectLauncherConfig[]>;
  listPullRequests(projectId: string, search?: string): Promise<RemotePrSummary[]>;
  launchPullRequest(projectId: string, pr: RemotePrSummary): Promise<LaunchedPrSession>;
  getActivePrLaunch(): Promise<LaunchedPrSession | null>;
  cleanupPrWorktree(launchId: string): Promise<LaunchedPrSession | null>;
}

declare global {
  interface Window {
    glassbox?: GlassboxApi;
  }
}

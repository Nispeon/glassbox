import type { BrowserNavigationState } from '../core/navigation-gestures.js';
import type { ChatMessage, WalkthroughSessionState } from '../core/types.js';

export type { BrowserNavigationState };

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
  getBrowserNavigationState?(): Promise<BrowserNavigationState>;
  onBrowserNavigationUpdate?(listener: (state: BrowserNavigationState) => void): () => void;
  browserGoBack?(): Promise<void>;
  browserGoForward?(): Promise<void>;
  browserReload?(): Promise<void>;
}

declare global {
  interface Window {
    glassbox?: GlassboxApi;
  }
}

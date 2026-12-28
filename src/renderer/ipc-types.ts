import type { BrowserNavigationState } from '../core/navigation-gestures.js';
import type { ChatMessage, WalkthroughSessionState } from '../core/types.js';
import type {
  VoiceLocale,
  VoiceRuntimeStatus,
  VoiceSynthesisRequest,
  VoiceSynthesisResult,
  VoiceTranscriptionRequest,
  VoiceTranscriptionResult,
  VoiceUpdateConfigInput,
} from '../core/voice.js';
import type { LinkPreviewData } from '../main/link-preview.js';

export type { LinkPreviewData };

export type { BrowserNavigationState };

export type {
  VoiceLocale,
  VoiceRuntimeStatus,
  VoiceSynthesisRequest,
  VoiceSynthesisResult,
  VoiceTranscriptionRequest,
  VoiceTranscriptionResult,
  VoiceUpdateConfigInput,
};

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
  clearStepError(sessionId: string, stepIndex?: number): Promise<WalkthroughSessionState>;
  endSession(sessionId: string): Promise<WalkthroughSessionState>;
  resetBrowserSession(): Promise<void>;
  navigateBrowser(url: string): Promise<void>;
  setBrowserBounds(bounds: BrowserViewportBounds): Promise<void>;
  fetchLinkPreview?(url: string): Promise<LinkPreviewData>;
  openExternalUrl?(url: string): Promise<void>;
  getBrowserNavigationState?(): Promise<BrowserNavigationState>;
  onBrowserNavigationUpdate?(listener: (state: BrowserNavigationState) => void): () => void;
  browserGoBack?(): Promise<void>;
  browserGoForward?(): Promise<void>;
  browserReload?(): Promise<void>;
  getVoiceStatus?(opts?: { probeProviders?: boolean }): Promise<VoiceRuntimeStatus>;
  updateVoiceConfig?(patch: VoiceUpdateConfigInput): Promise<VoiceRuntimeStatus>;
  synthesizeSpeech?(req: VoiceSynthesisRequest): Promise<VoiceSynthesisResult>;
  transcribeSpeech?(req: VoiceTranscriptionRequest): Promise<VoiceTranscriptionResult>;
  installLocalVoice?(locale: VoiceLocale): Promise<VoiceRuntimeStatus>;
  uninstallLocalVoices?(): Promise<VoiceRuntimeStatus>;
}

declare global {
  interface Window {
    glassbox?: GlassboxApi;
  }
}

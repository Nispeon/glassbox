import { contextBridge, ipcRenderer } from 'electron';
import type { BrowserNavigationState } from '../core/navigation-gestures.js';
import type { ChatMessage, WalkthroughSessionState } from '../core/types.js';
import type { ProjectLauncherConfig, RemotePrSummary } from '../launcher/index.js';
import type {
  BrowserViewportBounds,
  CodeWalkthroughExportFormat,
  GlassboxApi,
} from '../renderer/ipc-types.js';

const api: GlassboxApi = {
  getActiveSession: () => ipcRenderer.invoke('glassbox:get-active-session'),

  onSessionUpdate: (cb: (state: WalkthroughSessionState) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: WalkthroughSessionState) => {
      cb(state);
    };
    ipcRenderer.on('glassbox:session-update', listener);
    return () => {
      ipcRenderer.removeListener('glassbox:session-update', listener);
    };
  },

  runNextStep: (sessionId: string) => ipcRenderer.invoke('glassbox:run-next-step', sessionId),

  runStep: (sessionId: string, index: number) =>
    ipcRenderer.invoke('glassbox:run-step', sessionId, index),

  replayFromStart: (sessionId: string, opts?: { resetBrowserSession?: boolean }) =>
    ipcRenderer.invoke('glassbox:replay-from-start', sessionId, opts),

  selectSnapshot: (sessionId: string, stepIndex: number) =>
    ipcRenderer.invoke('glassbox:select-snapshot', sessionId, stepIndex),

  returnToLive: (sessionId: string) => ipcRenderer.invoke('glassbox:return-to-live', sessionId),

  selectCodeStop: (sessionId: string, index: number) =>
    ipcRenderer.invoke('glassbox:select-code-stop', sessionId, index),

  toggleCodeStopReviewed: (sessionId: string, stopId: string) =>
    ipcRenderer.invoke('glassbox:toggle-code-stop-reviewed', sessionId, stopId),

  exportCodeWalkthrough: (sessionId: string, format: CodeWalkthroughExportFormat) =>
    ipcRenderer.invoke('glassbox:export-code-walkthrough', sessionId, format),

  postUserMessage: (sessionId: string, text: string): Promise<ChatMessage> =>
    ipcRenderer.invoke('glassbox:post-user-message', sessionId, text),

  sendStepErrorToAgent: (sessionId: string, stepIndex: number): Promise<ChatMessage> =>
    ipcRenderer.invoke('glassbox:send-step-error', sessionId, stepIndex),

  clearStepError: (sessionId: string, stepIndex?: number): Promise<WalkthroughSessionState> =>
    ipcRenderer.invoke('glassbox:clear-step-error', sessionId, stepIndex),

  endSession: (sessionId: string) => ipcRenderer.invoke('glassbox:end-session', sessionId),

  resetBrowserSession: () => ipcRenderer.invoke('glassbox:reset-browser-session'),

  navigateBrowser: (url: string) => ipcRenderer.invoke('glassbox:navigate-browser', url),

  setBrowserBounds: (bounds: BrowserViewportBounds) =>
    ipcRenderer.invoke('glassbox:set-browser-bounds', bounds),

  listProjects: () => ipcRenderer.invoke('glassbox:list-projects'),

  upsertProject: (project: ProjectLauncherConfig) =>
    ipcRenderer.invoke('glassbox:upsert-project', project),

  removeProject: (projectId: string) =>
    ipcRenderer.invoke('glassbox:remove-project', projectId),

  readRepoConfig: (localPath: string) =>
    ipcRenderer.invoke('glassbox:read-repo-config', localPath),

  listPullRequests: (projectId: string, search?: string) =>
    ipcRenderer.invoke('glassbox:list-pull-requests', projectId, search),

  launchPullRequest: (projectId: string, pr: RemotePrSummary) =>
    ipcRenderer.invoke('glassbox:launch-pull-request', projectId, pr),

  getActivePrLaunch: () => ipcRenderer.invoke('glassbox:get-active-pr-launch'),

  cleanupPrWorktree: (launchId: string) =>
    ipcRenderer.invoke('glassbox:cleanup-pr-worktree', launchId),

  fetchLinkPreview: (url: string) => ipcRenderer.invoke('glassbox:fetch-link-preview', url),

  openExternalUrl: (url: string) => ipcRenderer.invoke('glassbox:open-external-url', url),

  getBrowserNavigationState: () => ipcRenderer.invoke('glassbox:get-browser-nav-state'),

  onBrowserNavigationUpdate: (listener: (state: BrowserNavigationState) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, state: BrowserNavigationState) => {
      listener(state);
    };
    ipcRenderer.on('glassbox:browser-nav-update', handler);
    return () => {
      ipcRenderer.removeListener('glassbox:browser-nav-update', handler);
    };
  },

  browserGoBack: () => ipcRenderer.invoke('glassbox:browser-go-back'),

  browserGoForward: () => ipcRenderer.invoke('glassbox:browser-go-forward'),

  browserReload: () => ipcRenderer.invoke('glassbox:browser-reload'),
};

contextBridge.exposeInMainWorld('glassbox', api);

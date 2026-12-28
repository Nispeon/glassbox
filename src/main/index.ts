import fs from 'node:fs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, session, shell, WebContentsView } from 'electron';
import { z } from 'zod';
import {
  createBridgeServer,
  removeRuntimeConfig,
  writeRuntimeConfig,
  type BridgeServer,
} from '../bridge/index.js';
import { createCdpBrowserDriver } from '../browser/index.js';
import {
  createWalkthroughEngine,
  exportCodeWalkthroughToHtml,
  exportCodeWalkthroughToMarkdown,
  mapAppCommandToNavAction,
  mapKeyInputToNavAction,
  type BrowserNavAction,
  type BrowserNavigationState,
  type WalkthroughEngine,
} from '../core/index.js';
import {
  ProjectLauncherConfigSchema,
  RemotePrSummarySchema,
  createGitHubGhProvider,
  createLaunchSessionTracker,
  createPrLauncher,
  createProjectRegistry,
  readRepoConfig,
  type LaunchSessionTracker,
  type PrLauncher,
  type ProjectRegistry,
  type RemotePrProvider,
} from '../launcher/index.js';
import type {
  BrowserViewportBounds,
  CodeWalkthroughExportFormat,
} from '../renderer/ipc-types.js';
import { createElectronCdpAdapter } from './electron-cdp-adapter.js';
import { createLocalGitDiffProvider } from './git-diff-reader.js';
import { fetchLinkPreview } from './link-preview.js';
import { isTrustedLocalHost } from './trusted-hosts.js';

function parseNonNegativeInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

let mainWindow: BrowserWindow | null = null;
let browserView: WebContentsView | null = null;
let browserViewVisible = false;
let bridgeServer: BridgeServer | null = null;
let prLauncher: PrLauncher | null = null;
let unsubscribeEngine: (() => void) | null = null;
let gestureNavListener: ((event: Electron.IpcMainEvent, payload: unknown) => void) | null = null;
let lastSwipeNavAt = 0;
const SWIPE_NAV_COOLDOWN_MS = 900;

function getBrowserNavigationState(): BrowserNavigationState {
  if (!browserView || browserView.webContents.isDestroyed()) {
    return { url: '', canGoBack: false, canGoForward: false, isLoading: false };
  }
  const wc = browserView.webContents;
  return {
    url: wc.getURL(),
    canGoBack: wc.navigationHistory.canGoBack(),
    canGoForward: wc.navigationHistory.canGoForward(),
    isLoading: wc.isLoading(),
  };
}

function emitBrowserNavigationState(): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('glassbox:browser-nav-update', getBrowserNavigationState());
  }
}

function executeBrowserNav(
  action: BrowserNavAction,
  opts?: { requireVisible?: boolean },
): boolean {
  if (!browserView || browserView.webContents.isDestroyed()) {
    return false;
  }
  if (opts?.requireVisible && !browserViewVisible) {
    return false;
  }

  const wc = browserView.webContents;
  switch (action) {
    case 'back':
      if (!wc.navigationHistory.canGoBack()) {
        return false;
      }
      wc.navigationHistory.goBack();
      break;
    case 'forward':
      if (!wc.navigationHistory.canGoForward()) {
        return false;
      }
      wc.navigationHistory.goForward();
      break;
    case 'reload':
      if (wc.isLoading()) {
        wc.stop();
      } else {
        wc.reload();
      }
      break;
  }

  emitBrowserNavigationState();
  return true;
}

function applyBrowserBounds(bounds: BrowserViewportBounds): void {
  if (!browserView) return;
  const visible = bounds.visible && bounds.width > 0 && bounds.height > 0;
  browserViewVisible = visible;
  browserView.setVisible(visible);
  if (visible) {
    browserView.setBounds({
      x: Math.round(bounds.x),
      y: Math.round(bounds.y),
      width: Math.round(bounds.width),
      height: Math.round(bounds.height),
    });
  }
}

async function createAppWindow(): Promise<void> {
  const partition = process.env.GLASSBOX_PARTITION || 'persist:glassbox';
  const browserSession = session.fromPartition(partition);

  // Auto-trust local self-signed HTTPS certs for loopback, RFC-reserved local dev TLDs
  // (*.localhost, *.test, *.local, *.invalid), and optional GLASSBOX_TRUSTED_HOSTS.
  browserSession.setCertificateVerifyProc((request, callback) => {
    if (isTrustedLocalHost(request.hostname, process.env.GLASSBOX_TRUSTED_HOSTS)) {
      callback(0);
      return;
    }
    callback(-3);
  });

  const preloadPath = path.join(__dirname, '../preload/index.cjs');
  const iconPath = path.join(__dirname, '../../build/icon.png');

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 960,
    minHeight: 620,
    title: 'Glassbox',
    backgroundColor: '#07111a',
    ...(fs.existsSync(iconPath) ? { icon: iconPath } : {}),
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    void url;
    return { action: 'deny' };
  });

  const browserNavPreloadPath = path.join(__dirname, '../preload/browser-nav.cjs');

  browserView = new WebContentsView({
    webPreferences: {
      session: browserSession,
      preload: browserNavPreloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.contentView.addChildView(browserView);
  browserViewVisible = false;
  browserView.setVisible(false);

  const wc = browserView.webContents;
  wc.on('did-navigate', emitBrowserNavigationState);
  wc.on('did-navigate-in-page', emitBrowserNavigationState);
  wc.on('did-start-loading', emitBrowserNavigationState);
  wc.on('did-stop-loading', emitBrowserNavigationState);
  wc.on('did-fail-load', emitBrowserNavigationState);
  wc.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const action = mapKeyInputToNavAction(input);
    if (!action) return;
    event.preventDefault();
    executeBrowserNav(action, { requireVisible: true });
  });

  mainWindow.on('app-command', (_event, cmd) => {
    const action = mapAppCommandToNavAction(cmd);
    if (action) {
      executeBrowserNav(action, { requireVisible: true });
    }
  });

  mainWindow.on('swipe', (_event, direction) => {
    if (direction === 'left') {
      executeBrowserNav('back', { requireVisible: true });
    } else if (direction === 'right') {
      executeBrowserNav('forward', { requireVisible: true });
    }
  });

  await browserView.webContents.loadURL('about:blank');

  const cdpAdapter = createElectronCdpAdapter(browserView.webContents);
  const browser = createCdpBrowserDriver(cdpAdapter, {
    actionTimeoutMs: parsePositiveInt(process.env.GLASSBOX_ACTION_TIMEOUT_MS, 10_000),
    telegraphMs: parseNonNegativeInt(process.env.GLASSBOX_TELEGRAPH_MS, 2000),
    screenshotFallback: async () => {
      if (!browserView) return undefined;
      const image = await browserView.webContents.capturePage();
      return image.isEmpty() ? undefined : image.toDataURL();
    },
  });

  const engine: WalkthroughEngine = createWalkthroughEngine({
    browser,
    gitDiffProvider: createLocalGitDiffProvider(),
    idlePauseMs: parsePositiveInt(process.env.GLASSBOX_IDLE_PAUSE_MS, 5 * 60 * 1000),
    defaultAwaitTimeoutMs: parsePositiveInt(process.env.GLASSBOX_AWAIT_TIMEOUT_MS, 45_000),
    defaultHeartbeatMs: parsePositiveInt(process.env.GLASSBOX_HEARTBEAT_MS, 10_000),
  });

  const projectRegistry = createProjectRegistry();
  const prProvider = createGitHubGhProvider();
  prLauncher = createPrLauncher();
  const launchTracker = createLaunchSessionTracker();

  unsubscribeEngine = engine.subscribe((state) => {
    launchTracker.onSessionUpdate(state);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('glassbox:session-update', state);
    }
  });

  registerIpcHandlers(engine, browser, projectRegistry, prProvider, prLauncher, launchTracker);

  const requestedPort = parsePositiveInt(process.env.GLASSBOX_BRIDGE_PORT, 0);
  bridgeServer = createBridgeServer({
    engine,
    browser,
    port: requestedPort,
  });

  const conn = await bridgeServer.start();
  writeRuntimeConfig(
    {
      port: conn.port,
      token: conn.token,
      pid: process.pid,
    },
    process.env.GLASSBOX_RUNTIME_DIR,
  );

  const devUrl = process.env.GLASSBOX_DEV_URL;
  if (devUrl) {
    await mainWindow.loadURL(devUrl);
  } else {
    const rendererHtml = path.join(__dirname, '../renderer/index.html');
    await mainWindow.loadFile(rendererHtml);
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
    browserView = null;
    browserViewVisible = false;
  });
}

const IPC_HANDLE_CHANNELS = [
  'glassbox:get-active-session',
  'glassbox:run-next-step',
  'glassbox:run-step',
  'glassbox:replay-from-start',
  'glassbox:select-snapshot',
  'glassbox:return-to-live',
  'glassbox:select-code-stop',
  'glassbox:toggle-code-stop-reviewed',
  'glassbox:export-code-walkthrough',
  'glassbox:post-user-message',
  'glassbox:send-step-error',
  'glassbox:clear-step-error',
  'glassbox:end-session',
  'glassbox:reset-browser-session',
  'glassbox:navigate-browser',
  'glassbox:set-browser-bounds',
  'glassbox:list-projects',
  'glassbox:upsert-project',
  'glassbox:remove-project',
  'glassbox:read-repo-config',
  'glassbox:list-pull-requests',
  'glassbox:launch-pull-request',
  'glassbox:get-active-pr-launch',
  'glassbox:cleanup-pr-worktree',
  'glassbox:fetch-link-preview',
  'glassbox:open-external-url',
  'glassbox:get-browser-nav-state',
  'glassbox:browser-go-back',
  'glassbox:browser-go-forward',
  'glassbox:browser-reload',
] as const;

const NonEmptyIdSchema = z.string().trim().min(1);
const OptionalSearchSchema = z.string().optional();

function unregisterIpcHandlers(): void {
  for (const channel of IPC_HANDLE_CHANNELS) {
    ipcMain.removeHandler(channel);
  }
  if (gestureNavListener) {
    ipcMain.removeListener('glassbox:browser-gesture-nav', gestureNavListener);
    gestureNavListener = null;
  }
}

function registerIpcHandlers(
  engine: WalkthroughEngine,
  browser: ReturnType<typeof createCdpBrowserDriver>,
  projectRegistry: ProjectRegistry,
  prProvider: RemotePrProvider,
  launcher: PrLauncher,
  launchTracker: LaunchSessionTracker,
): void {
  unregisterIpcHandlers();
  ipcMain.handle('glassbox:get-active-session', () => engine.getActiveSession());
  ipcMain.handle('glassbox:run-next-step', (_e, sessionId: string) =>
    engine.runNextStep(sessionId),
  );
  ipcMain.handle('glassbox:run-step', (_e, sessionId: string, index: number) =>
    engine.runStep(sessionId, index),
  );
  ipcMain.handle(
    'glassbox:replay-from-start',
    (_e, sessionId: string, opts?: { resetBrowserSession?: boolean }) =>
      engine.replayFromStart(sessionId, opts),
  );
  ipcMain.handle('glassbox:select-snapshot', (_e, sessionId: string, stepIndex: number) =>
    engine.selectSnapshot(sessionId, stepIndex),
  );
  ipcMain.handle('glassbox:return-to-live', (_e, sessionId: string) =>
    engine.returnToLive(sessionId),
  );
  ipcMain.handle('glassbox:select-code-stop', (_e, sessionId: string, index: number) =>
    engine.selectCodeStop(sessionId, index),
  );
  ipcMain.handle(
    'glassbox:toggle-code-stop-reviewed',
    (_e, sessionId: string, stopId: string) =>
      engine.toggleCodeStopReviewed(sessionId, stopId),
  );
  ipcMain.handle(
    'glassbox:export-code-walkthrough',
    async (_e, sessionId: string, format: CodeWalkthroughExportFormat) => {
      const state = engine.getState(sessionId);
      const cw = state.codeWalkthrough;
      if (!cw) {
        throw new Error(`No code walkthrough attached to session "${sessionId}"`);
      }

      const slug =
        cw.plan.title
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '') || 'code-walkthrough';
      const ext = format === 'html' ? 'html' : 'md';
      const filename = `${slug}-walkthrough.${ext}`;
      const content =
        format === 'html'
          ? exportCodeWalkthroughToHtml(cw)
          : exportCodeWalkthroughToMarkdown(cw);

      if (mainWindow && !mainWindow.isDestroyed()) {
        const result = await dialog.showSaveDialog(mainWindow, {
          defaultPath: filename,
          filters:
            format === 'html'
              ? [{ name: 'HTML Document', extensions: ['html'] }]
              : [{ name: 'Markdown Document', extensions: ['md'] }],
        });
        if (!result.canceled && result.filePath) {
          await writeFile(result.filePath, content, 'utf8');
          return { filename, content, savedPath: result.filePath };
        }
      }

      return { filename, content };
    },
  );
  ipcMain.handle('glassbox:post-user-message', (_e, sessionId: string, text: string) =>
    engine.postUserMessage(sessionId, text),
  );
  ipcMain.handle('glassbox:send-step-error', (_e, sessionId: string, stepIndex: number) =>
    engine.sendStepErrorToAgent(sessionId, stepIndex),
  );
  ipcMain.handle('glassbox:clear-step-error', (_e, sessionId: string, stepIndex?: number) =>
    engine.clearStepError(sessionId, stepIndex),
  );
  ipcMain.handle('glassbox:end-session', async (_e, sessionId: string) => {
    const state = await engine.endSession(sessionId);
    const associatedLaunchId = launchTracker.consumeSessionLaunch(sessionId);
    if (associatedLaunchId) {
      await launcher.stopLaunchedProcesses(associatedLaunchId).catch(() => undefined);
    }
    return state;
  });
  ipcMain.handle('glassbox:reset-browser-session', () => browser.resetSession());
  ipcMain.handle('glassbox:navigate-browser', (_e, url: string) => browser.goto(url));
  ipcMain.handle('glassbox:set-browser-bounds', (_e, bounds: BrowserViewportBounds) => {
    applyBrowserBounds(bounds);
  });

  ipcMain.handle('glassbox:list-projects', () => projectRegistry.listProjects());
  ipcMain.handle('glassbox:upsert-project', (_e, project: unknown) =>
    projectRegistry.upsertProject(ProjectLauncherConfigSchema.parse(project)),
  );
  ipcMain.handle('glassbox:remove-project', (_e, projectId: unknown) =>
    projectRegistry.removeProject(NonEmptyIdSchema.parse(projectId)),
  );
  ipcMain.handle('glassbox:read-repo-config', (_e, localPath: unknown) =>
    readRepoConfig(NonEmptyIdSchema.parse(localPath)),
  );
  ipcMain.handle(
    'glassbox:list-pull-requests',
    async (_e, projectId: unknown, search?: unknown) => {
      const safeProjectId = NonEmptyIdSchema.parse(projectId);
      const safeSearch = OptionalSearchSchema.parse(search);
      const project = projectRegistry.getProject(safeProjectId);
      if (!project) {
        throw new Error(`Project "${safeProjectId}" was not found.`);
      }
      return prProvider.listOpenPrs(project.repo, { search: safeSearch });
    },
  );
  ipcMain.handle(
    'glassbox:launch-pull-request',
    async (_e, projectId: unknown, pr: unknown) => {
      const safeProjectId = NonEmptyIdSchema.parse(projectId);
      const safePr = RemotePrSummarySchema.parse(pr);
      const project = projectRegistry.getProject(safeProjectId);
      if (!project) {
        throw new Error(`Project "${safeProjectId}" was not found.`);
      }
      const previousActiveSessionId = engine.getActiveSession()?.sessionId ?? null;
      const launched = await launcher.launchPullRequest({ project, pr: safePr });
      launchTracker.onLaunchStarted(launched.launchId, previousActiveSessionId);
      return launched;
    },
  );
  ipcMain.handle('glassbox:get-active-pr-launch', () => launcher.getActiveLaunch());
  ipcMain.handle('glassbox:cleanup-pr-worktree', (_e, launchId: unknown) => {
    const safeLaunchId = NonEmptyIdSchema.parse(launchId);
    launchTracker.onLaunchCleaned(safeLaunchId);
    return launcher.cleanupWorktree(safeLaunchId);
  });

  ipcMain.handle('glassbox:fetch-link-preview', (_e, url: string) => fetchLinkPreview(url));
  ipcMain.handle('glassbox:open-external-url', async (_e, rawUrl: string) => {
    const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';
    if (!trimmed) {
      throw new Error('External URL must not be empty.');
    }
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error(
        `Unsupported external URL protocol "${parsed.protocol}": only http: and https: are allowed.`,
      );
    }
    await shell.openExternal(parsed.toString());
  });
  ipcMain.handle('glassbox:get-browser-nav-state', () => getBrowserNavigationState());
  ipcMain.handle('glassbox:browser-go-back', () => {
    executeBrowserNav('back');
  });
  ipcMain.handle('glassbox:browser-go-forward', () => {
    executeBrowserNav('forward');
  });
  ipcMain.handle('glassbox:browser-reload', () => {
    executeBrowserNav('reload');
  });

  gestureNavListener = (event, payload) => {
    if (!browserView || browserView.webContents.isDestroyed()) return;
    if (event.sender !== browserView.webContents) return;
    if (!payload || typeof payload !== 'object') return;
    const { action, source } = payload as { action?: unknown; source?: unknown };
    if (action !== 'back' && action !== 'forward' && action !== 'reload') return;
    if (source !== 'swipe' && source !== 'mouse') return;

    if (source === 'swipe') {
      const now = Date.now();
      if (now - lastSwipeNavAt < SWIPE_NAV_COOLDOWN_MS) {
        return;
      }
      if (executeBrowserNav(action, { requireVisible: true })) {
        lastSwipeNavAt = now;
      }
      return;
    }

    executeBrowserNav(action, { requireVisible: true });
  };
  ipcMain.on('glassbox:browser-gesture-nav', gestureNavListener);
}

async function cleanup(): Promise<void> {
  unregisterIpcHandlers();
  unsubscribeEngine?.();
  unsubscribeEngine = null;
  removeRuntimeConfig(process.env.GLASSBOX_RUNTIME_DIR);
  if (prLauncher) {
    const launcher = prLauncher;
    prLauncher = null;
    const activeLaunch = launcher.getActiveLaunch();
    if (activeLaunch) {
      await launcher.stopLaunchedProcesses(activeLaunch.launchId).catch(() => undefined);
    }
  }
  if (bridgeServer) {
    const server = bridgeServer;
    bridgeServer = null;
    await server.stop().catch(() => undefined);
  }
}

const allowMulti = process.env.GLASSBOX_ALLOW_MULTI_INSTANCE === '1';
const gotLock = allowMulti ? true : app.requestSingleInstanceLock();

if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    void createAppWindow();
  });

  app.on('before-quit', () => {
    void cleanup();
  });

  app.on('window-all-closed', () => {
    void cleanup().finally(() => {
      app.quit();
    });
  });
}

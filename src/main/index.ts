import fs from 'node:fs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, session, WebContentsView } from 'electron';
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
  type WalkthroughEngine,
} from '../core/index.js';
import {
  createGitHubGhProvider,
  createPrLauncher,
  createProjectRegistry,
  type PrLauncher,
  type ProjectLauncherConfig,
  type ProjectRegistry,
  type RemotePrProvider,
  type RemotePrSummary,
} from '../launcher/index.js';
import type {
  BrowserViewportBounds,
  CodeWalkthroughExportFormat,
} from '../renderer/ipc-types.js';
import { createElectronCdpAdapter } from './electron-cdp-adapter.js';
import { createLocalGitDiffProvider } from './git-diff-reader.js';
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
let bridgeServer: BridgeServer | null = null;
let prLauncher: PrLauncher | null = null;
let unsubscribeEngine: (() => void) | null = null;

function applyBrowserBounds(bounds: BrowserViewportBounds): void {
  if (!browserView) return;
  const visible = bounds.visible && bounds.width > 0 && bounds.height > 0;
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

  browserView = new WebContentsView({
    webPreferences: {
      session: browserSession,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.contentView.addChildView(browserView);
  browserView.setVisible(false);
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

  unsubscribeEngine = engine.subscribe((state) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('glassbox:session-update', state);
    }
  });

  const projectRegistry = createProjectRegistry();
  const prProvider = createGitHubGhProvider();
  prLauncher = createPrLauncher();

  registerIpcHandlers(engine, browser, projectRegistry, prProvider, prLauncher);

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
  });
}

function registerIpcHandlers(
  engine: WalkthroughEngine,
  browser: ReturnType<typeof createCdpBrowserDriver>,
  projectRegistry: ProjectRegistry,
  prProvider: RemotePrProvider,
  launcher: PrLauncher,
): void {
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
  ipcMain.handle('glassbox:end-session', async (_e, sessionId: string) => {
    const state = await engine.endSession(sessionId);
    const activeLaunch = launcher.getActiveLaunch();
    if (activeLaunch) {
      await launcher.stopLaunchedProcesses(activeLaunch.launchId).catch(() => undefined);
    }
    return state;
  });
  ipcMain.handle('glassbox:reset-browser-session', () => browser.resetSession());
  ipcMain.handle('glassbox:navigate-browser', (_e, url: string) => browser.goto(url));
  ipcMain.handle('glassbox:set-browser-bounds', (_e, bounds: BrowserViewportBounds) => {
    applyBrowserBounds(bounds);
  });

  ipcMain.handle('glassbox:list-projects', () => projectRegistry.listProjects());
  ipcMain.handle('glassbox:upsert-project', (_e, project: ProjectLauncherConfig) =>
    projectRegistry.upsertProject(project),
  );
  ipcMain.handle('glassbox:remove-project', (_e, projectId: string) =>
    projectRegistry.removeProject(projectId),
  );
  ipcMain.handle('glassbox:list-pull-requests', async (_e, projectId: string, search?: string) => {
    const project = projectRegistry.getProject(projectId);
    if (!project) {
      throw new Error(`Project "${projectId}" was not found.`);
    }
    return prProvider.listOpenPrs(project.repo, { search });
  });
  ipcMain.handle(
    'glassbox:launch-pull-request',
    async (_e, projectId: string, pr: RemotePrSummary) => {
      const project = projectRegistry.getProject(projectId);
      if (!project) {
        throw new Error(`Project "${projectId}" was not found.`);
      }
      return launcher.launchPullRequest({ project, pr });
    },
  );
  ipcMain.handle('glassbox:get-active-pr-launch', () => launcher.getActiveLaunch());
  ipcMain.handle('glassbox:cleanup-pr-worktree', (_e, launchId: string) =>
    launcher.cleanupWorktree(launchId),
  );
}

async function cleanup(): Promise<void> {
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

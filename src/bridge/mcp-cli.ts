import { spawn } from 'node:child_process';
import { existsSync, readdirSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createGlassboxMcpServer, type BridgeConnection } from './mcp-server.js';
import { readRuntimeConfig } from './runtime-config.js';

const LAUNCH_TIMEOUT_MS = 15_000;
const POLL_INTERVAL_MS = 150;
const HEALTH_TIMEOUT_MS = 1_500;

function configToConnection(runtimeDir?: string): BridgeConnection | null {
  const config = readRuntimeConfig(runtimeDir);
  if (!config) return null;
  return {
    url: `http://127.0.0.1:${config.port}`,
    token: config.token,
  };
}

async function checkHealth(conn: BridgeConnection): Promise<boolean> {
  try {
    const res = await fetch(`${conn.url}/health`, {
      headers: { Authorization: `Bearer ${conn.token}` },
      signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
    });
    if (!res.ok) return false;
    const body = (await res.json()) as { ok?: boolean };
    return body.ok === true;
  } catch {
    return false;
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function resolvePackageRoot(): string {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  // Works both from src/bridge/mcp-cli.ts and bundled dist/mcp/cli.mjs
  return path.resolve(currentDir, '../..');
}

export interface DesktopLaunchEnvOptions {
  platform?: NodeJS.Platform;
  uid?: number;
  defaultRuntimeDir?: string;
  x11UnixDir?: string;
}

/**
 * MCP clients (such as @modelcontextprotocol/sdk's StdioClientTransport) strip desktop
 * display variables like DISPLAY, WAYLAND_DISPLAY, and XDG_RUNTIME_DIR by default.
 * On Linux, recover active session display sockets so detached Electron launches cleanly.
 */
export function buildDesktopLaunchEnv(
  baseEnv: NodeJS.ProcessEnv = process.env,
  opts: DesktopLaunchEnvOptions = {},
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...baseEnv };
  const platform = opts.platform ?? process.platform;
  if (platform !== 'linux') {
    return env;
  }

  const uid = opts.uid ?? (typeof process.getuid === 'function' ? process.getuid() : undefined);
  const candidateRuntimeDir =
    env.XDG_RUNTIME_DIR ||
    opts.defaultRuntimeDir ||
    (uid !== undefined ? `/run/user/${uid}` : undefined);

  if (candidateRuntimeDir && existsSync(candidateRuntimeDir)) {
    if (!env.XDG_RUNTIME_DIR) {
      env.XDG_RUNTIME_DIR = candidateRuntimeDir;
    }

    if (!env.WAYLAND_DISPLAY) {
      try {
        const waylandSocket = readdirSync(candidateRuntimeDir)
          .filter((name) => /^wayland-\d+$/.test(name))
          .sort()[0];
        if (waylandSocket) {
          env.WAYLAND_DISPLAY = waylandSocket;
          if (!env.ELECTRON_OZONE_PLATFORM_HINT) {
            env.ELECTRON_OZONE_PLATFORM_HINT = 'auto';
          }
        }
      } catch {
        // Ignore unreadable runtime directories.
      }
    }

    if (!env.DBUS_SESSION_BUS_ADDRESS) {
      const busPath = path.join(candidateRuntimeDir, 'bus');
      if (existsSync(busPath)) {
        env.DBUS_SESSION_BUS_ADDRESS = `unix:path=${busPath}`;
      }
    }
  }

  if (!env.DISPLAY) {
    const x11Dir = opts.x11UnixDir ?? '/tmp/.X11-unix';
    if (existsSync(x11Dir)) {
      try {
        const xSocket = readdirSync(x11Dir)
          .map((name) => /^X(\d+)$/.exec(name))
          .filter((match): match is RegExpExecArray => match !== null)
          .sort((a, b) => Number(a[1]) - Number(b[1]))[0];
        if (xSocket?.[1] !== undefined) {
          env.DISPLAY = `:${xSocket[1]}`;
        }
      } catch {
        // Ignore unreadable X11 socket directories.
      }
    }
  }

  return env;
}

function spawnDetachedApp(): void {
  const launchEnv = buildDesktopLaunchEnv(process.env);
  const customCmd = process.env.GLASSBOX_APP_CMD?.trim();
  if (customCmd) {
    const child = spawn(customCmd, {
      shell: true,
      detached: true,
      stdio: 'ignore',
      env: launchEnv,
    });
    child.unref();
    return;
  }

  const packageRoot = resolvePackageRoot();
  const electronBinName = process.platform === 'win32' ? 'electron.cmd' : 'electron';
  const localElectron = path.join(packageRoot, 'node_modules', '.bin', electronBinName);
  const command = existsSync(localElectron) ? localElectron : electronBinName;

  const child = spawn(command, [packageRoot], {
    cwd: packageRoot,
    detached: true,
    stdio: 'ignore',
    env: launchEnv,
  });
  child.unref();
}

/**
 * Creates a connection resolver + lazy Electron launcher for the MCP stdio CLI.
 */
export function createCliBridgeConnector(opts?: {
  runtimeDir?: string;
  launchTimeoutMs?: number;
  spawnApp?: () => void;
}) {
  const runtimeDir = opts?.runtimeDir;
  const launchTimeoutMs = opts?.launchTimeoutMs ?? LAUNCH_TIMEOUT_MS;
  const spawnApp = opts?.spawnApp ?? spawnDetachedApp;
  let inFlightLaunch: Promise<BridgeConnection> | null = null;

  async function getConnection(): Promise<BridgeConnection | null> {
    return configToConnection(runtimeDir);
  }

  async function ensureAppRunning(): Promise<BridgeConnection> {
    if (inFlightLaunch) {
      return inFlightLaunch;
    }

    inFlightLaunch = (async () => {
      const existing = configToConnection(runtimeDir);
      if (existing && (await checkHealth(existing))) {
        return existing;
      }

      spawnApp();

      const deadline = Date.now() + launchTimeoutMs;
      while (Date.now() < deadline) {
        const candidate = configToConnection(runtimeDir);
        if (candidate && (await checkHealth(candidate))) {
          return candidate;
        }
        await delay(POLL_INTERVAL_MS);
      }

      throw new Error(
        `Timed out after ${launchTimeoutMs}ms waiting for Glassbox bridge to become healthy.`,
      );
    })();

    try {
      return await inFlightLaunch;
    } finally {
      inFlightLaunch = null;
    }
  }

  return { getConnection, ensureAppRunning };
}

export async function runMcpCli(): Promise<void> {
  const connector = createCliBridgeConnector();
  const server = createGlassboxMcpServer({
    getConnection: connector.getConnection,
    ensureAppRunning: connector.ensureAppRunning,
  });

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

function isExecutedAsCli(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return pathToFileURL(realpathSync(entry)).href === import.meta.url;
  } catch {
    return false;
  }
}

if (isExecutedAsCli()) {
  runMcpCli().catch((err) => {
    const message = err instanceof Error ? err.stack ?? err.message : String(err);
    process.stderr.write(`glassbox-mcp fatal error: ${message}\n`);
    process.exit(1);
  });
}

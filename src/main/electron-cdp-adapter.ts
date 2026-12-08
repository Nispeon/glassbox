import type { WebContents } from 'electron';
import type { CdpSessionAdapter } from '../browser/index.js';

/**
 * Adapts Electron's `webContents.debugger` into Glassbox's `CdpSessionAdapter`,
 * allowing the exact same CDP browser driver to run in both Electron and headless Playwright tests.
 */
export function createElectronCdpAdapter(webContents: WebContents): CdpSessionAdapter {
  const dbg = webContents.debugger;
  if (!dbg.isAttached()) {
    dbg.attach('1.3');
  }

  const listeners = new Map<string, Set<(params: Record<string, unknown>) => void>>();

  const handleMessage = (
    _event: Electron.Event,
    method: string,
    params: Record<string, unknown>,
  ): void => {
    const handlers = listeners.get(method);
    if (!handlers) return;
    for (const handler of handlers) {
      handler(params ?? {});
    }
  };

  dbg.on('message', handleMessage);

  return {
    send<T = unknown>(method: string, params?: Record<string, unknown>): Promise<T> {
      if (!dbg.isAttached()) {
        dbg.attach('1.3');
      }
      return dbg.sendCommand(method, params) as Promise<T>;
    },

    on(event: string, listener: (params: Record<string, unknown>) => void): void {
      let set = listeners.get(event);
      if (!set) {
        set = new Set();
        listeners.set(event, set);
      }
      set.add(listener);
    },

    off(event: string, listener: (params: Record<string, unknown>) => void): void {
      listeners.get(event)?.delete(listener);
    },
  };
}

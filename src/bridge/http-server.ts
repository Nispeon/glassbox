import { timingSafeEqual } from 'node:crypto';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import { z, ZodError } from 'zod';
import type { WalkthroughEngine } from '../core/engine.js';
import {
  ElementLocatorSchema,
  StepActionSchema,
  StepHighlightSpecSchema,
} from '../core/schemas.js';
import type {
  BrowserDriver,
  CodeWalkthroughEditOp,
  CodeWalkthroughPlan,
  PlanEditOp,
  WalkthroughPlan,
} from '../core/types.js';
import { generateAuthToken } from './runtime-config.js';

export interface BridgeServerDeps {
  engine: WalkthroughEngine;
  browser: BrowserDriver;
  token?: string;
  host?: string;
  port?: number;
}

export interface BridgeConnectionInfo {
  port: number;
  host: string;
  token: string;
  url: string;
}

export interface BridgeServer {
  start(): Promise<BridgeConnectionInfo>;
  stop(): Promise<void>;
  getPort(): number;
  getToken(): string;
}

class HttpError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

const MAX_BODY_BYTES = 10 * 1024 * 1024;

const NavigateBodySchema = z.object({
  url: z.string().min(1),
});

const ActionBodySchema = z.object({
  action: StepActionSchema,
  opts: z
    .object({
      spotlightLabel: z.string().optional(),
      skipTelegraph: z.boolean().optional(),
    })
    .optional(),
});

const HighlightBodySchema = z.union([
  z.object({
    targets: z.array(StepHighlightSpecSchema).min(1),
  }),
  z.object({
    locator: ElementLocatorSchema,
    label: z.string().optional(),
    append: z.boolean().optional(),
  }),
]);

const RunStepBodySchema = z.object({
  index: z.number().int().min(0),
});

const ReplayBodySchema = z
  .object({
    resetBrowserSession: z.boolean().optional(),
  })
  .optional();

const ClearErrorBodySchema = z
  .object({
    stepIndex: z.number().int().min(0).optional(),
  })
  .optional();

const ReplyBodySchema = z.object({
  text: z.string().min(1),
});

const AwaitBodySchema = z
  .object({
    timeoutMs: z.number().int().positive().optional(),
    heartbeatMs: z.number().int().nonnegative().optional(),
  })
  .optional();

function isAuthorized(req: IncomingMessage, expectedToken: string): boolean {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return false;
  }
  const provided = header.slice('Bearer '.length);
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expectedToken, 'utf8');
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
}

async function readJsonBody(req: IncomingMessage, allowEmpty = false): Promise<unknown> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;

  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > MAX_BODY_BYTES) {
      throw new HttpError(413, 'Request body too large');
    }
    chunks.push(buf);
  }

  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (raw.length === 0) {
    if (allowEmpty) return undefined;
    throw new HttpError(400, 'Expected JSON request body');
  }

  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new HttpError(400, 'Invalid JSON body');
  }
}

function sendJson(res: ServerResponse, statusCode: number, payload: unknown): void {
  if (res.writableEnded || res.destroyed) return;
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function writeNdjsonLine(res: ServerResponse, payload: unknown): void {
  if (res.writableEnded || res.destroyed) return;
  res.write(`${JSON.stringify(payload)}\n`);
}

function classifyError(err: unknown): { statusCode: number; message: string } {
  if (err instanceof HttpError) {
    return { statusCode: err.statusCode, message: err.message };
  }
  if (err instanceof ZodError) {
    return {
      statusCode: 400,
      message: err.issues.map((issue) => `${issue.path.join('.') || 'input'}: ${issue.message}`).join('; '),
    };
  }
  const message = err instanceof Error ? err.message : String(err);
  if (message.includes('not found')) {
    return { statusCode: 404, message };
  }
  if (
    message.includes('out of bounds') ||
    message.includes('Duplicate walkthrough step ID') ||
    message.includes('Duplicate code walkthrough stop ID') ||
    message.includes('Cannot update unknown step') ||
    message.includes('Cannot remove unknown step') ||
    message.includes('Cannot update unknown stop') ||
    message.includes('Cannot remove unknown stop') ||
    message.includes('No code walkthrough attached') ||
    message.includes('reorder_steps') ||
    message.includes('reorder_stops') ||
    message.includes('No next step') ||
    message.includes('Cannot clear step error') ||
    message.includes('Invalid')
  ) {
    return { statusCode: 400, message };
  }
  return { statusCode: 500, message };
}

/**
 * Creates an authenticated localhost HTTP bridge server exposing walkthrough engine
 * operations, NDJSON long-poll streaming, and browser driver controls.
 */
export function createBridgeServer(deps: BridgeServerDeps): BridgeServer {
  const host = deps.host ?? '127.0.0.1';
  const configuredPort = deps.port ?? 0;
  const token = deps.token ?? generateAuthToken();
  let boundPort = 0;

  async function handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!isAuthorized(req, token)) {
      sendJson(res, 401, { error: 'Unauthorized' });
      return;
    }

    const method = req.method ?? 'GET';
    const url = new URL(req.url ?? '/', `http://${host}`);
    const pathname = url.pathname;

    if (method === 'GET' && pathname === '/health') {
      const active = deps.engine.getActiveSession();
      sendJson(res, 200, { ok: true, activeSessionId: active?.sessionId ?? null });
      return;
    }

    if (method === 'POST' && pathname === '/sessions') {
      const body = (await readJsonBody(req)) as WalkthroughPlan;
      const session = deps.engine.createSession(body);
      sendJson(res, 201, session);
      return;
    }

    if (method === 'POST' && pathname === '/code-walkthrough') {
      const rawBody = (await readJsonBody(req)) as Record<string, unknown>;
      let plan: CodeWalkthroughPlan;
      let sessionId: string | undefined;
      if (rawBody && typeof rawBody === 'object' && 'plan' in rawBody && typeof rawBody.plan === 'object' && rawBody.plan !== null) {
        plan = rawBody.plan as CodeWalkthroughPlan;
        sessionId = typeof rawBody.sessionId === 'string' ? rawBody.sessionId : undefined;
      } else {
        const { sessionId: bodySessionId, ...rest } = rawBody;
        sessionId = typeof bodySessionId === 'string' ? bodySessionId : undefined;
        plan = rest as unknown as CodeWalkthroughPlan;
      }
      const session = await deps.engine.createCodeWalkthrough(
        plan,
        sessionId !== undefined ? { sessionId } : undefined,
      );
      sendJson(res, 201, session);
      return;
    }

    if (method === 'GET' && pathname === '/sessions/active') {
      sendJson(res, 200, deps.engine.getActiveSession());
      return;
    }

    if (method === 'POST' && pathname === '/browser/navigate') {
      const body = NavigateBodySchema.parse(await readJsonBody(req));
      await deps.browser.goto(body.url);
      sendJson(res, 200, { ok: true, url: await deps.browser.getCurrentUrl() });
      return;
    }

    if (method === 'POST' && pathname === '/browser/action') {
      const body = ActionBodySchema.parse(await readJsonBody(req));
      await deps.browser.performAction(body.action, body.opts);
      sendJson(res, 200, { ok: true });
      return;
    }

    if (method === 'POST' && pathname === '/browser/highlight') {
      const body = HighlightBodySchema.parse(await readJsonBody(req));
      if ('targets' in body) {
        await deps.browser.highlightMany(body.targets);
      } else {
        await deps.browser.highlight(
          body.locator,
          body.label,
          body.append !== undefined ? { append: body.append } : undefined,
        );
      }
      sendJson(res, 200, { ok: true });
      return;
    }

    if (method === 'POST' && pathname === '/browser/clear-highlight') {
      await deps.browser.clearHighlight();
      sendJson(res, 200, { ok: true });
      return;
    }

    if (method === 'GET' && pathname === '/browser/snapshot') {
      const currentUrl = await deps.browser.getCurrentUrl();
      const domSummary = await deps.browser.captureDomSnapshot();
      sendJson(res, 200, { url: currentUrl, domSummary });
      return;
    }

    if (method === 'POST' && pathname === '/browser/reset') {
      await deps.browser.resetSession();
      sendJson(res, 200, { ok: true });
      return;
    }

    const sessionMatch = /^\/sessions\/([^/]+)(?:\/(.+))?$/.exec(pathname);
    if (sessionMatch) {
      const sessionId = decodeURIComponent(sessionMatch[1]!);
      const subroute = sessionMatch[2];

      if (method === 'GET' && !subroute) {
        sendJson(res, 200, deps.engine.getState(sessionId));
        return;
      }

      if (method === 'POST' && subroute === 'edit') {
        const rawBody = await readJsonBody(req);
        const ops = Array.isArray(rawBody)
          ? (rawBody as PlanEditOp[])
          : ((rawBody as { ops?: PlanEditOp[] } | null)?.ops ?? []);
        sendJson(res, 200, deps.engine.editPlan(sessionId, ops));
        return;
      }

      if (method === 'POST' && subroute === 'code-walkthrough/edit') {
        const rawBody = await readJsonBody(req);
        const ops = Array.isArray(rawBody)
          ? (rawBody as CodeWalkthroughEditOp[])
          : ((rawBody as { ops?: CodeWalkthroughEditOp[] } | null)?.ops ?? []);
        sendJson(res, 200, await deps.engine.editCodeWalkthrough(sessionId, ops));
        return;
      }

      if (method === 'POST' && subroute === 'run-next') {
        sendJson(res, 200, await deps.engine.runNextStep(sessionId));
        return;
      }

      if (method === 'POST' && subroute === 'run-step') {
        const body = RunStepBodySchema.parse(await readJsonBody(req));
        sendJson(res, 200, await deps.engine.runStep(sessionId, body.index));
        return;
      }

      if (method === 'POST' && subroute === 'replay') {
        const body = ReplayBodySchema.parse(await readJsonBody(req, true));
        sendJson(res, 200, await deps.engine.replayFromStart(sessionId, body));
        return;
      }

      if (method === 'POST' && subroute === 'clear-error') {
        const body = ClearErrorBodySchema.parse(await readJsonBody(req, true));
        sendJson(res, 200, deps.engine.clearStepError(sessionId, body?.stepIndex));
        return;
      }

      if (method === 'POST' && subroute === 'reply') {
        const body = ReplyBodySchema.parse(await readJsonBody(req));
        sendJson(res, 200, deps.engine.postAgentReply(sessionId, body.text));
        return;
      }

      if (method === 'POST' && subroute === 'end') {
        sendJson(res, 200, deps.engine.endSession(sessionId));
        return;
      }

      if (method === 'POST' && subroute === 'await') {
        const body = AwaitBodySchema.parse(await readJsonBody(req, true));
        // Validate session existence before flushing NDJSON headers.
        deps.engine.getState(sessionId);

        res.writeHead(200, {
          'Content-Type': 'application/x-ndjson; charset=utf-8',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
        });
        res.flushHeaders();

        try {
          const result = await deps.engine.awaitUserEvent(sessionId, {
            ...(body?.timeoutMs !== undefined ? { timeoutMs: body.timeoutMs } : {}),
            ...(body?.heartbeatMs !== undefined ? { heartbeatMs: body.heartbeatMs } : {}),
            onProgress: (info) => {
              writeNdjsonLine(res, {
                type: 'progress',
                elapsedMs: info.elapsedMs,
                message: info.message,
              });
            },
          });
          writeNdjsonLine(res, { type: 'result', data: result });
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          writeNdjsonLine(res, { type: 'error', error: message });
        } finally {
          if (!res.writableEnded && !res.destroyed) {
            res.end();
          }
        }
        return;
      }
    }

    sendJson(res, 404, { error: `Route not found: ${method} ${pathname}` });
  }

  const server = http.createServer((req, res) => {
    void handleRequest(req, res).catch((err) => {
      const { statusCode, message } = classifyError(err);
      if (!res.headersSent) {
        sendJson(res, statusCode, { error: message });
      } else if (!res.writableEnded && !res.destroyed) {
        res.end();
      }
    });
  });

  return {
    start(): Promise<BridgeConnectionInfo> {
      return new Promise((resolve, reject) => {
        if (server.listening && boundPort > 0) {
          resolve({
            port: boundPort,
            host,
            token,
            url: `http://${host}:${boundPort}`,
          });
          return;
        }

        const onError = (err: Error) => {
          server.off('listening', onListening);
          reject(err);
        };
        const onListening = () => {
          server.off('error', onError);
          const address = server.address();
          if (!address || typeof address === 'string') {
            reject(new Error('Bridge server failed to bind to a TCP port'));
            return;
          }
          boundPort = address.port;
          resolve({
            port: boundPort,
            host,
            token,
            url: `http://${host}:${boundPort}`,
          });
        };

        server.once('error', onError);
        server.once('listening', onListening);
        server.listen(configuredPort, host);
      });
    },

    stop(): Promise<void> {
      return new Promise((resolve, reject) => {
        if (!server.listening) {
          boundPort = 0;
          resolve();
          return;
        }
        server.closeAllConnections?.();
        server.close((err) => {
          boundPort = 0;
          if (err) reject(err);
          else resolve();
        });
      });
    },

    getPort(): number {
      return boundPort;
    },

    getToken(): string {
      return token;
    },
  };
}

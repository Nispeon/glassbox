import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_INDEX_PATH = path.join(__dirname, 'public', 'index.html');

const SESSION_COOKIE_NAME = 'gb_demo_session';
const BASE_PRICE_CENTS = 12000;
const EXPRESS_SHIPPING_CENTS = 1500;
const VALID_PROMO_CODE = 'SAVE20';
const PROMO_DISCOUNT_PERCENT = 20;

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader) return cookies;
  for (const part of cookieHeader.split(';')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex === -1) continue;
    const key = part.slice(0, eqIndex).trim();
    const val = part.slice(eqIndex + 1).trim();
    if (key) {
      cookies[key] = decodeURIComponent(val);
    }
  }
  return cookies;
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    const err = new Error('Invalid JSON request body');
    err.statusCode = 400;
    throw err;
  }
}

export function createDemoAppServer(options = {}) {
  const fulfillmentDelayMs =
    typeof options.fulfillmentDelayMs === 'number' ? options.fulfillmentDelayMs : 280;

  const sessions = new Map();
  const orders = [];
  const pendingTimers = new Set();
  const htmlContent = readFileSync(PUBLIC_INDEX_PATH, 'utf8');

  const wss = new WebSocketServer({ noServer: true });

  function broadcastWs(payload) {
    const encoded = JSON.stringify(payload);
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(encoded);
      }
    }
  }

  wss.on('connection', (ws) => {
    ws.send(
      JSON.stringify({
        type: 'connected',
        serverTime: new Date().toISOString(),
      }),
    );
  });

  function scheduleFulfillmentStage(order, stage, delayMs) {
    const timer = setTimeout(() => {
      pendingTimers.delete(timer);
      order.status = stage;
      broadcastWs({
        type: 'order_update',
        orderId: order.orderId,
        stage,
        timestamp: new Date().toISOString(),
      });
    }, delayMs);
    pendingTimers.add(timer);
  }

  function handleGetIndex(res) {
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(htmlContent);
  }

  function handleGetMe(req, res) {
    const cookies = parseCookies(req.headers.cookie);
    const sessionId = cookies[SESSION_COOKIE_NAME];
    const user = sessionId ? sessions.get(sessionId) ?? null : null;
    sendJson(res, 200, {
      authenticated: Boolean(user),
      user,
    });
  }

  async function handleLogin(req, res) {
    const body = await readJsonBody(req);
    const email = typeof body.email === 'string' ? body.email.trim() : '';
    if (!email || !email.includes('@')) {
      sendJson(res, 400, { error: 'Please enter a valid work email address.' });
      return;
    }

    const sessionId = randomUUID();
    const user = { email, plan: 'Pro' };
    sessions.set(sessionId, user);

    sendJson(
      res,
      200,
      { authenticated: true, user },
      {
        'Set-Cookie': `${SESSION_COOKIE_NAME}=${encodeURIComponent(sessionId)}; Path=/; HttpOnly; SameSite=Lax`,
      },
    );
  }

  function handleLogout(req, res) {
    const cookies = parseCookies(req.headers.cookie);
    const sessionId = cookies[SESSION_COOKIE_NAME];
    if (sessionId) {
      sessions.delete(sessionId);
    }

    sendJson(
      res,
      200,
      { authenticated: false, user: null },
      {
        'Set-Cookie': `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`,
      },
    );
  }

  async function handleApplyPromo(req, res) {
    const body = await readJsonBody(req);
    const rawCode = typeof body.code === 'string' ? body.code.trim() : '';
    const normalized = rawCode.toUpperCase();

    if (normalized === VALID_PROMO_CODE) {
      sendJson(res, 200, {
        valid: true,
        code: VALID_PROMO_CODE,
        discountPercent: PROMO_DISCOUNT_PERCENT,
        message: '20% discount applied',
      });
      return;
    }

    sendJson(res, 400, {
      valid: false,
      error: `Promo code "${rawCode}" is invalid or expired`,
    });
  }

  async function handleCreateOrder(req, res) {
    const body = await readJsonBody(req);
    const customerName = typeof body.customerName === 'string' ? body.customerName.trim() : '';
    const email = typeof body.email === 'string' ? body.email.trim() : '';

    if (!customerName || !email) {
      sendJson(res, 400, {
        error: 'Both customerName and email are required to place an order.',
      });
      return;
    }

    const shippingTier = body.shippingTier === 'express' ? 'express' : 'standard';
    const rawPromo = typeof body.promoCode === 'string' ? body.promoCode.trim().toUpperCase() : '';
    const promoCode = rawPromo === VALID_PROMO_CODE ? VALID_PROMO_CODE : null;

    const shippingCents = shippingTier === 'express' ? EXPRESS_SHIPPING_CENTS : 0;
    const subtotalCents = BASE_PRICE_CENTS + shippingCents;
    const discountCents = promoCode
      ? Math.round((subtotalCents * PROMO_DISCOUNT_PERCENT) / 100)
      : 0;
    const totalCents = subtotalCents - discountCents;

    const order = {
      orderId: `ord_${randomUUID().slice(0, 8)}`,
      status: 'confirmed',
      email,
      customerName,
      shippingTier,
      promoCode,
      subtotalCents,
      discountCents,
      totalCents,
      createdAt: new Date().toISOString(),
    };

    orders.unshift(order);

    scheduleFulfillmentStage(order, 'payment_captured', fulfillmentDelayMs);
    scheduleFulfillmentStage(order, 'dispatched', fulfillmentDelayMs * 2);

    sendJson(res, 201, order);
  }

  function handleListOrders(res) {
    sendJson(res, 200, { orders });
  }

  const server = createServer(async (req, res) => {
    const reqUrl = new URL(req.url ?? '/', `http://${req.headers.host ?? '127.0.0.1'}`);
    const { pathname } = reqUrl;
    const method = (req.method ?? 'GET').toUpperCase();

    try {
      if (method === 'GET' && pathname === '/') {
        handleGetIndex(res);
        return;
      }
      if (method === 'GET' && pathname === '/api/me') {
        handleGetMe(req, res);
        return;
      }
      if (method === 'POST' && pathname === '/api/login') {
        await handleLogin(req, res);
        return;
      }
      if (method === 'POST' && pathname === '/api/logout') {
        handleLogout(req, res);
        return;
      }
      if (method === 'POST' && pathname === '/api/promo') {
        await handleApplyPromo(req, res);
        return;
      }
      if (method === 'POST' && pathname === '/api/orders') {
        await handleCreateOrder(req, res);
        return;
      }
      if (method === 'GET' && pathname === '/api/orders') {
        handleListOrders(res);
        return;
      }

      sendJson(res, 404, { error: `Route ${method} ${pathname} not found` });
    } catch (err) {
      const statusCode = err && typeof err === 'object' && 'statusCode' in err ? err.statusCode : 500;
      const message = err instanceof Error ? err.message : 'Internal server error';
      sendJson(res, Number(statusCode) || 500, { error: message });
    }
  });

  server.on('upgrade', (req, socket, head) => {
    const reqUrl = new URL(req.url ?? '/', `http://${req.headers.host ?? '127.0.0.1'}`);
    if (reqUrl.pathname !== '/ws') {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  function start(port = Number(process.env.PORT || 4173), host = '127.0.0.1') {
    return new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, () => {
        server.off('error', reject);
        const addr = server.address();
        const boundPort = typeof addr === 'object' && addr ? addr.port : port;
        resolve({
          host,
          port: boundPort,
          url: `http://${host}:${boundPort}`,
        });
      });
    });
  }

  function close() {
    for (const timer of pendingTimers) {
      clearTimeout(timer);
    }
    pendingTimers.clear();

    for (const client of wss.clients) {
      client.terminate();
    }

    return new Promise((resolve) => {
      wss.close(() => {
        if (!server.listening) {
          resolve();
          return;
        }
        server.close(() => resolve());
      });
    });
  }

  return { server, wss, start, close };
}

function isExecutedDirectly() {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return pathToFileURL(entry).href === import.meta.url;
  } catch {
    return false;
  }
}

if (isExecutedDirectly()) {
  const port = Number(process.env.PORT || 4173);
  const host = '127.0.0.1';
  const app = createDemoAppServer();
  const { url } = await app.start(port, host);
  console.log(`Acme Cloud Demo App listening on ${url}`);

  const shutdown = async () => {
    await app.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

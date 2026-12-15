import demoAppRawHtml from '../../examples/demo-app/public/index.html?raw';
import { DEMO_BASE_URL } from './demo-plans.js';

export interface DemoAppShimOptions {
  baseUrl?: string;
  fulfillmentDelayMs?: number;
  fetchDelayMs?: number;
}

/**
 * Builds the in-browser Acme Cloud Express Checkout HTML with an inline fetch/WebSocket/console shim
 * injected before the application's script so the page runs 100% offline in an iframe while
 * emitting real NetworkCapture, WebSocketCapture, and ConsoleCapture events to Glassbox.
 */
export function buildDemoAppHtml(opts: DemoAppShimOptions = {}): string {
  const baseUrl = (opts.baseUrl ?? DEMO_BASE_URL).replace(/\/+$/, '');
  const fulfillmentDelayMs = opts.fulfillmentDelayMs ?? 160;
  const fetchDelayMs = opts.fetchDelayMs ?? 12;

  const configJson = JSON.stringify({
    baseUrl,
    fulfillmentDelayMs,
    fetchDelayMs,
  });

  const shimScript = `<script data-glassbox-demo-shim="true">
(() => {
  var cfg = ${configJson};
  var BASE_PRICE_CENTS = 12000;
  var EXPRESS_SHIPPING_CENTS = 1500;
  var VALID_PROMO_CODE = 'SAVE20';
  var PROMO_DISCOUNT_PERCENT = 20;
  var SESSION_COOKIE_NAME = 'gb_demo_session';

  var fe = null;
  try {
    fe = window.frameElement;
  } catch (e) {
    fe = null;
  }

  var backendState = (fe && fe.__glassboxDemoBackendState) || {
    sessionId: null,
    user: null,
    orders: [],
  };
  if (fe) {
    fe.__glassboxDemoBackendState = backendState;
  }

  var capture = {
    network: [],
    webSockets: [],
    consoleLogs: [],
    inFlightCount: 0,
    pendingInitCount: 0,
    pendingFulfillmentCount: 0,
    seq: 0,
  };
  window.__glassboxDemoCapture = capture;

  function emit(kind, entry) {
    if (kind === 'network') capture.network.push(entry);
    else if (kind === 'websocket') capture.webSockets.push(entry);
    else if (kind === 'console') capture.consoleLogs.push(entry);

    if (fe && typeof fe.__glassboxCaptureSink === 'function') {
      try {
        fe.__glassboxCaptureSink(kind, entry);
      } catch (e) {}
    }
  }

  function randomHex(len) {
    var chars = '0123456789abcdef';
    var out = '';
    for (var i = 0; i < len; i++) {
      out += chars[Math.floor(Math.random() * chars.length)];
    }
    return out;
  }

  function formatDisplayUrl(rawUrl) {
    try {
      var str = String(rawUrl || '/');
      if (str.startsWith('http://') || str.startsWith('https://')) {
        return str;
      }
      if (!str.startsWith('/')) str = '/' + str;
      return cfg.baseUrl + str;
    } catch (e) {
      return cfg.baseUrl + '/';
    }
  }

  function parsePathname(rawUrl) {
    var str = String(rawUrl || '/');
    try {
      if (str.startsWith('http://') || str.startsWith('https://')) {
        return new URL(str).pathname;
      }
    } catch (e) {}
    var qIdx = str.indexOf('?');
    return qIdx === -1 ? str : str.slice(0, qIdx);
  }

  var openSockets = [];
  var pendingTimers = new Set();

  function trackTimer(fn, ms) {
    var id = setTimeout(function () {
      pendingTimers.delete(id);
      fn();
    }, ms);
    pendingTimers.add(id);
    return id;
  }

  window.addEventListener('beforeunload', function () {
    pendingTimers.forEach(function (id) {
      clearTimeout(id);
    });
    pendingTimers.clear();
  });

  function makeEvent(type, extra) {
    var ev = { type: type };
    if (extra) {
      for (var k in extra) {
        if (Object.prototype.hasOwnProperty.call(extra, k)) {
          ev[k] = extra[k];
        }
      }
    }
    return ev;
  }

  function MockWebSocket(url) {
    var wsUrl = String(url || '');
    if (!wsUrl || wsUrl.indexOf('/ws') !== -1) {
      var wsBase = cfg.baseUrl.replace(/^http:/, 'ws:').replace(/^https:/, 'wss:');
      wsUrl = wsBase + '/ws';
    }
    this.url = wsUrl;
    this.readyState = 0; // CONNECTING
    this._listeners = { open: [], message: [], close: [], error: [] };
    this.onopen = null;
    this.onmessage = null;
    this.onclose = null;
    this.onerror = null;

    var self = this;
    openSockets.push(self);
    capture.pendingInitCount += 1;

    trackTimer(function () {
      capture.pendingInitCount = Math.max(0, capture.pendingInitCount - 1);
      if (self.readyState !== 0) return;
      self.readyState = 1; // OPEN
      self._dispatch('open', makeEvent('open'));
      var welcome = JSON.stringify({
        type: 'connected',
        serverTime: new Date().toISOString(),
      });
      self._receiveFrame(welcome);
    }, 8);
  }

  MockWebSocket.CONNECTING = 0;
  MockWebSocket.OPEN = 1;
  MockWebSocket.CLOSING = 2;
  MockWebSocket.CLOSED = 3;

  MockWebSocket.prototype.addEventListener = function (type, listener) {
    if (!this._listeners[type]) this._listeners[type] = [];
    if (typeof listener === 'function') {
      this._listeners[type].push(listener);
    }
  };

  MockWebSocket.prototype.removeEventListener = function (type, listener) {
    var list = this._listeners[type];
    if (!list) return;
    var idx = list.indexOf(listener);
    if (idx !== -1) list.splice(idx, 1);
  };

  MockWebSocket.prototype._dispatch = function (type, event) {
    var handler = this['on' + type];
    if (typeof handler === 'function') {
      try { handler.call(this, event); } catch (e) {}
    }
    var list = (this._listeners[type] || []).slice();
    for (var i = 0; i < list.length; i++) {
      try { list[i].call(this, event); } catch (e) {}
    }
  };

  MockWebSocket.prototype._receiveFrame = function (payload) {
    if (this.readyState !== 1) return;
    emit('websocket', {
      id: 'ws_' + (++capture.seq),
      url: this.url,
      direction: 'received',
      payload: payload,
      timestamp: Date.now(),
    });
    this._dispatch('message', makeEvent('message', { data: payload }));
  };

  MockWebSocket.prototype.send = function (data) {
    var payload = typeof data === 'string' ? data : String(data);
    emit('websocket', {
      id: 'ws_' + (++capture.seq),
      url: this.url,
      direction: 'sent',
      payload: payload,
      timestamp: Date.now(),
    });
  };

  MockWebSocket.prototype.close = function () {
    if (this.readyState >= 2) return;
    this.readyState = 3;
    var idx = openSockets.indexOf(this);
    if (idx !== -1) openSockets.splice(idx, 1);
    this._dispatch('close', makeEvent('close', { code: 1000, reason: '' }));
  };

  window.WebSocket = MockWebSocket;

  function broadcastWs(payloadObj) {
    var encoded = JSON.stringify(payloadObj);
    for (var i = 0; i < openSockets.length; i++) {
      openSockets[i]._receiveFrame(encoded);
    }
  }

  function scheduleFulfillmentStage(order, stage, delayMs) {
    capture.pendingFulfillmentCount += 1;
    trackTimer(function () {
      capture.pendingFulfillmentCount = Math.max(0, capture.pendingFulfillmentCount - 1);
      order.status = stage;
      broadcastWs({
        type: 'order_update',
        orderId: order.orderId,
        stage: stage,
        timestamp: new Date().toISOString(),
      });
    }, delayMs);
  }

  function handleApiRequest(method, pathname, bodyText) {
    var body = {};
    if (bodyText) {
      try {
        body = JSON.parse(bodyText);
      } catch (e) {
        return {
          status: 400,
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
          payload: { error: 'Invalid JSON request body' },
        };
      }
    }

    if (method === 'GET' && pathname === '/api/me') {
      return {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        payload: {
          authenticated: Boolean(backendState.user),
          user: backendState.user,
        },
      };
    }

    if (method === 'POST' && pathname === '/api/login') {
      var email = typeof body.email === 'string' ? body.email.trim() : '';
      if (!email || email.indexOf('@') === -1) {
        return {
          status: 400,
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
          payload: { error: 'Please enter a valid work email address.' },
        };
      }
      var sessionId = randomHex(8) + '-' + randomHex(4) + '-4' + randomHex(3) + '-8' + randomHex(3) + '-' + randomHex(12);
      var user = { email: email, plan: 'Pro' };
      backendState.sessionId = sessionId;
      backendState.user = user;
      return {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Set-Cookie': SESSION_COOKIE_NAME + '=' + encodeURIComponent(sessionId) + '; Path=/; HttpOnly; SameSite=Lax',
        },
        payload: { authenticated: true, user: user },
      };
    }

    if (method === 'POST' && pathname === '/api/logout') {
      backendState.sessionId = null;
      backendState.user = null;
      return {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Set-Cookie': SESSION_COOKIE_NAME + '=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax',
        },
        payload: { authenticated: false, user: null },
      };
    }

    if (method === 'POST' && pathname === '/api/promo') {
      var rawCode = typeof body.code === 'string' ? body.code.trim() : '';
      var normalized = rawCode.toUpperCase();
      if (normalized === VALID_PROMO_CODE) {
        return {
          status: 200,
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
          payload: {
            valid: true,
            code: VALID_PROMO_CODE,
            discountPercent: PROMO_DISCOUNT_PERCENT,
            message: '20% discount applied',
          },
        };
      }
      return {
        status: 400,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        payload: {
          valid: false,
          error: 'Promo code "' + rawCode + '" is invalid or expired',
        },
      };
    }

    if (method === 'POST' && pathname === '/api/orders') {
      var customerName = typeof body.customerName === 'string' ? body.customerName.trim() : '';
      var orderEmail = typeof body.email === 'string' ? body.email.trim() : '';
      if (!customerName || !orderEmail) {
        return {
          status: 400,
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
          payload: { error: 'Both customerName and email are required to place an order.' },
        };
      }

      var shippingTier = body.shippingTier === 'express' ? 'express' : 'standard';
      var rawPromo = typeof body.promoCode === 'string' ? body.promoCode.trim().toUpperCase() : '';
      var promoCode = rawPromo === VALID_PROMO_CODE ? VALID_PROMO_CODE : null;

      var shippingCents = shippingTier === 'express' ? EXPRESS_SHIPPING_CENTS : 0;
      var subtotalCents = BASE_PRICE_CENTS + shippingCents;
      var discountCents = promoCode ? Math.round((subtotalCents * PROMO_DISCOUNT_PERCENT) / 100) : 0;
      var totalCents = subtotalCents - discountCents;

      var order = {
        orderId: 'ord_' + randomHex(8),
        status: 'confirmed',
        email: orderEmail,
        customerName: customerName,
        shippingTier: shippingTier,
        promoCode: promoCode,
        subtotalCents: subtotalCents,
        discountCents: discountCents,
        totalCents: totalCents,
        createdAt: new Date().toISOString(),
      };
      backendState.orders.unshift(order);

      scheduleFulfillmentStage(order, 'payment_captured', cfg.fulfillmentDelayMs);
      scheduleFulfillmentStage(order, 'dispatched', cfg.fulfillmentDelayMs * 2);

      return {
        status: 201,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        payload: order,
      };
    }

    if (method === 'GET' && pathname === '/api/orders') {
      return {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        payload: { orders: backendState.orders },
      };
    }

    return {
      status: 404,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      payload: { error: 'Route ' + method + ' ' + pathname + ' not found' },
    };
  }

  var originalFetch = typeof window.fetch === 'function' ? window.fetch.bind(window) : null;

  window.fetch = function (input, init) {
    var rawUrl = typeof input === 'string' ? input : (input && input.url) || '/';
    var pathname = parsePathname(rawUrl);

    if (!pathname.startsWith('/api/')) {
      if (originalFetch) return originalFetch(input, init);
      return Promise.reject(new Error('Unsupported fetch URL in demo shim: ' + rawUrl));
    }

    var method = String((init && init.method) || (typeof input !== 'string' && input && input.method) || 'GET').toUpperCase();
    var bodyText = init && typeof init.body === 'string' ? init.body : undefined;
    var reqHeaders = (init && init.headers && typeof init.headers === 'object') ? Object.assign({}, init.headers) : undefined;
    var startMs = Date.now();
    capture.inFlightCount += 1;

    return new Promise(function (resolve) {
      trackTimer(function () {
        capture.inFlightCount = Math.max(0, capture.inFlightCount - 1);
        var result = handleApiRequest(method, pathname, bodyText);
        var responseBody = JSON.stringify(result.payload);
        var durationMs = Math.max(4, Date.now() - startMs);

        emit('network', {
          id: 'net_' + (++capture.seq),
          method: method,
          url: formatDisplayUrl(rawUrl),
          resourceType: 'fetch',
          status: result.status,
          durationMs: durationMs,
          requestHeaders: reqHeaders,
          requestBody: bodyText,
          responseHeaders: result.headers,
          responseBody: responseBody,
          timestamp: Date.now(),
        });

        var headerMap = {};
        for (var hk in result.headers) {
          if (Object.prototype.hasOwnProperty.call(result.headers, hk)) {
            headerMap[hk.toLowerCase()] = result.headers[hk];
          }
        }

        resolve({
          ok: result.status >= 200 && result.status < 300,
          status: result.status,
          statusText: result.status >= 400 ? 'Bad Request' : 'OK',
          url: formatDisplayUrl(rawUrl),
          headers: {
            get: function (name) {
              return headerMap[String(name).toLowerCase()] || null;
            },
          },
          json: function () {
            return Promise.resolve(result.payload);
          },
          text: function () {
            return Promise.resolve(responseBody);
          },
        });
      }, cfg.fetchDelayMs);
    });
  };

  ['log', 'info', 'warn', 'error'].forEach(function (level) {
    var orig = console[level];
    console[level] = function () {
      var parts = [];
      for (var i = 0; i < arguments.length; i++) {
        var arg = arguments[i];
        if (typeof arg === 'string') parts.push(arg);
        else {
          try { parts.push(JSON.stringify(arg)); } catch (e) { parts.push(String(arg)); }
        }
      }
      emit('console', {
        level: level,
        text: parts.join(' '),
        timestamp: Date.now(),
      });
      if (typeof orig === 'function') {
        orig.apply(console, arguments);
      }
    };
  });
})();
</script>`;

  const targetMarker = '<script>';
  const idx = demoAppRawHtml.indexOf(targetMarker);
  if (idx === -1) {
    throw new Error('Could not find <script> tag in examples/demo-app/public/index.html');
  }

  return (
    demoAppRawHtml.slice(0, idx) +
    shimScript +
    '\n    ' +
    demoAppRawHtml.slice(idx)
  );
}

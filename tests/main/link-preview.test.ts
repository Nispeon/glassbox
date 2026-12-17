import http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { fetchLinkPreview, parseHtmlLinkPreview } from '../../src/main/link-preview.js';

describe('parseHtmlLinkPreview', () => {
  it('extracts OpenGraph metadata, decodes HTML entities, and resolves relative image/favicon URLs', () => {
    const html = `<!doctype html>
      <html>
        <head>
          <title>Fallback Title</title>
          <meta property="og:title" content="Glassbox &amp; Checkout &#x2014; PR #9" />
          <meta content="Inspect &quot;atomic&quot; updates &amp; verify &#39;safe&#39; links." property="og:description" />
          <meta property="og:site_name" content="Acme Docs" />
          <meta property="og:image" content="/assets/og-banner.png?v=1&amp;fmt=webp" />
          <link rel="shortcut icon" href="../icons/favicon.ico" />
        </head>
        <body></body>
      </html>`;

    const result = parseHtmlLinkPreview('https://docs.example.com/guides/checkout', html, 200);

    expect(result).toEqual({
      url: 'https://docs.example.com/guides/checkout',
      hostname: 'docs.example.com',
      protocol: 'https:',
      title: 'Glassbox & Checkout — PR #9',
      description: 'Inspect "atomic" updates & verify \'safe\' links.',
      siteName: 'Acme Docs',
      imageUrl: 'https://docs.example.com/assets/og-banner.png?v=1&fmt=webp',
      faviconUrl: 'https://docs.example.com/icons/favicon.ico',
      statusCode: 200,
      fetched: true,
    });
  });

  it('falls back to <title> and meta[name="description"] and caps overly long values', () => {
    const longTitle = 'A'.repeat(240);
    const longDesc = 'B'.repeat(400);
    const html = `<!doctype html>
      <html>
        <head>
          <title>  ${longTitle}  </title>
          <meta name="description" content="${longDesc}" />
        </head>
      </html>`;

    const result = parseHtmlLinkPreview('http://localhost:3000/page', html);
    expect(result.fetched).toBe(true);
    expect(result.protocol).toBe('http:');
    expect(result.hostname).toBe('localhost');
    expect(result.title.length).toBeLessThanOrEqual(180);
    expect(result.title.endsWith('…')).toBe(true);
    expect(result.description?.length).toBeLessThanOrEqual(320);
    expect(result.description?.endsWith('…')).toBe(true);
  });

  it('rejects javascript:, data:, and file: URLs in og:image and link icon attributes', () => {
    const html = `<!doctype html>
      <html>
        <head>
          <title>Safe Title</title>
          <meta property="og:image" content="javascript:alert(1)" />
          <meta name="twitter:image" content="data:image/svg+xml,<svg></svg>" />
          <link rel="icon" href="data:image/png;base64,AAAA" />
          <link rel="apple-touch-icon" href="file:///etc/passwd" />
        </head>
      </html>`;

    const result = parseHtmlLinkPreview('https://example.com/post', html);
    expect(result.title).toBe('Safe Title');
    expect(result.imageUrl).toBeUndefined();
    expect(result.faviconUrl).toBeUndefined();
  });
});

describe('fetchLinkPreview', () => {
  const servers: http.Server[] = [];

  afterEach(async () => {
    await Promise.all(
      servers.splice(0).map(
        (srv) =>
          new Promise<void>((resolve) => {
            srv.close(() => resolve());
          }),
      ),
    );
  });

  async function startTestServer(
    handler: http.RequestListener,
  ): Promise<string> {
    const srv = http.createServer(handler);
    servers.push(srv);
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
    const addr = srv.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Failed to bind test HTTP server');
    }
    return `http://127.0.0.1:${addr.port}`;
  }

  it('rejects non-http(s) protocols such as file:, javascript:, and data:', async () => {
    await expect(fetchLinkPreview('file:///etc/passwd')).rejects.toThrow(/http: and https:/i);
    await expect(fetchLinkPreview('javascript:alert(1)')).rejects.toThrow(/http: and https:/i);
    await expect(fetchLinkPreview('data:text/html,<script>alert(1)</script>')).rejects.toThrow(
      /http: and https:/i,
    );
  });

  it('fetches and parses OpenGraph HTML from a real local HTTP server', async () => {
    const baseUrl = await startTestServer((req, res) => {
      if (req.url === '/article') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html>
          <html>
            <head>
              <meta property="og:title" content="Local Integration Article" />
              <meta property="og:description" content="Served over real HTTP." />
              <meta property="og:image" content="/cover.png" />
              <link rel="icon" href="/favicon.svg" />
            </head>
            <body><p>Hello world</p></body>
          </html>`);
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });

    const htmlPreview = await fetchLinkPreview(`${baseUrl}/article`);
    expect(htmlPreview).toEqual({
      url: `${baseUrl}/article`,
      hostname: '127.0.0.1',
      protocol: 'http:',
      title: 'Local Integration Article',
      description: 'Served over real HTTP.',
      imageUrl: `${baseUrl}/cover.png`,
      faviconUrl: `${baseUrl}/favicon.svg`,
      statusCode: 200,
      fetched: true,
    });

    const jsonFallback = await fetchLinkPreview(`${baseUrl}/api/health`);
    expect(jsonFallback).toEqual({
      url: `${baseUrl}/api/health`,
      hostname: '127.0.0.1',
      protocol: 'http:',
      title: '127.0.0.1',
      statusCode: 200,
      fetched: false,
    });
  });

  it('caps buffered response bytes at maxBytes and returns graceful fallback on timeout/error', async () => {
    const padding = 'x'.repeat(8192);
    const largeHtml = `<html><head><title>Bounded Head</title></head><body>${padding}</body></html>`;

    const boundedResult = await fetchLinkPreview('https://example.com/large', {
      maxBytes: 1024,
      fetchImpl: async () =>
        new Response(largeHtml, {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        }),
    });
    expect(boundedResult.fetched).toBe(true);
    expect(boundedResult.title).toBe('Bounded Head');

    const errorFallback = await fetchLinkPreview('https://offline.example.test/docs', {
      fetchImpl: async () => {
        throw new Error('ECONNREFUSED');
      },
    });
    expect(errorFallback).toEqual({
      url: 'https://offline.example.test/docs',
      hostname: 'offline.example.test',
      protocol: 'https:',
      title: 'offline.example.test',
      fetched: false,
    });

    const timeoutFallback = await fetchLinkPreview('https://slow.example.test/docs', {
      timeoutMs: 25,
      fetchImpl: (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('The operation was aborted due to timeout', 'TimeoutError'));
          });
        }),
    });
    expect(timeoutFallback).toEqual({
      url: 'https://slow.example.test/docs',
      hostname: 'slow.example.test',
      protocol: 'https:',
      title: 'slow.example.test',
      fetched: false,
    });
  });
});

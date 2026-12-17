export interface LinkPreviewData {
  url: string;
  hostname: string;
  protocol: 'http:' | 'https:';
  title: string;
  description?: string;
  siteName?: string;
  imageUrl?: string;
  faviconUrl?: string;
  statusCode?: number;
  fetched: boolean;
}

const DEFAULT_TIMEOUT_MS = 5000;
const DEFAULT_MAX_BYTES = 65_536;
const MAX_TITLE_LENGTH = 180;
const MAX_DESCRIPTION_LENGTH = 320;
const MAX_SITE_NAME_LENGTH = 100;

const NAMED_HTML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  copy: '©',
  reg: '®',
  trade: '™',
  laquo: '«',
  raquo: '»',
  middot: '·',
  bull: '•',
  times: '×',
  divide: '÷',
  plusmn: '±',
  euro: '€',
  pound: '£',
  yen: '¥',
  cent: '¢',
};

function parseHttpUrl(rawUrl: string): URL {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error('Link URL must not be empty.');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid URL: "${rawUrl}"`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(
      `Unsupported URL protocol "${parsed.protocol}": only http: and https: URLs are allowed.`,
    );
  }

  return parsed;
}

function decodeHtmlEntities(input: string): string {
  return input.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (full, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const codePoint = Number.parseInt(entity.slice(2), 16);
      if (
        Number.isFinite(codePoint) &&
        codePoint > 0 &&
        codePoint <= 0x10ffff &&
        (codePoint < 0xd800 || codePoint > 0xdfff)
      ) {
        return String.fromCodePoint(codePoint);
      }
      return full;
    }

    if (entity.startsWith('#')) {
      const codePoint = Number.parseInt(entity.slice(1), 10);
      if (
        Number.isFinite(codePoint) &&
        codePoint > 0 &&
        codePoint <= 0x10ffff &&
        (codePoint < 0xd800 || codePoint > 0xdfff)
      ) {
        return String.fromCodePoint(codePoint);
      }
      return full;
    }

    return NAMED_HTML_ENTITIES[entity] ?? NAMED_HTML_ENTITIES[entity.toLowerCase()] ?? full;
  });
}

function normalizeText(raw: string | undefined, maxLength: number): string | undefined {
  if (!raw) return undefined;
  const normalized = decodeHtmlEntities(raw).replace(/\s+/g, ' ').trim();
  if (!normalized) return undefined;
  if (normalized.length <= maxLength) return normalized;
  return `${normalized.slice(0, maxLength - 1).trimEnd()}…`;
}

function resolveSafeHttpUrl(candidate: string | undefined, baseUrl: string): string | undefined {
  if (!candidate) return undefined;
  const decoded = decodeHtmlEntities(candidate).trim();
  if (!decoded) return undefined;

  try {
    const resolved = new URL(decoded, baseUrl);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') {
      return undefined;
    }
    return resolved.toString();
  } catch {
    return undefined;
  }
}

function parseAttributes(attrText: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRe = /([a-zA-Z0-9:_-]+)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  for (const match of attrText.matchAll(attrRe)) {
    const rawKey = match[1];
    if (!rawKey) continue;
    const key = rawKey.toLowerCase();
    const val = match[2] ?? match[3] ?? match[4] ?? '';
    if (!(key in attrs)) {
      attrs[key] = val;
    }
  }
  return attrs;
}

/**
 * Parses OpenGraph, Twitter Card, `<title>`, and `<link rel="icon">` metadata from HTML.
 * Strictly validates that resolved `imageUrl` and `faviconUrl` use `http:` or `https:`.
 */
export function parseHtmlLinkPreview(
  url: string,
  html: string,
  statusCode?: number,
): LinkPreviewData {
  const parsedUrl = parseHttpUrl(url);
  const baseUrl = parsedUrl.toString();

  const sanitizedHtml = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ');

  const metaValues = new Map<string, string>();
  for (const match of sanitizedHtml.matchAll(/<meta\b([^>]*)>/gi)) {
    const attrs = parseAttributes(match[1] ?? '');
    const key = (attrs.property ?? attrs.name ?? '').trim().toLowerCase();
    const content = attrs.content;
    if (key && content !== undefined && !metaValues.has(key)) {
      metaValues.set(key, content);
    }
  }

  let titleTagText: string | undefined;
  const titleMatch = sanitizedHtml.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  if (titleMatch?.[1]) {
    titleTagText = titleMatch[1].replace(/<[^>]+>/g, '');
  }

  let iconHref: string | undefined;
  let appleTouchHref: string | undefined;
  for (const match of sanitizedHtml.matchAll(/<link\b([^>]*)>/gi)) {
    const attrs = parseAttributes(match[1] ?? '');
    const href = attrs.href;
    if (!href) continue;
    const relTokens = (attrs.rel ?? '')
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    if (relTokens.includes('icon')) {
      if (!iconHref) iconHref = href;
    } else if (relTokens.includes('apple-touch-icon')) {
      if (!appleTouchHref) appleTouchHref = href;
    }
  }

  const rawTitle =
    metaValues.get('og:title') ?? metaValues.get('twitter:title') ?? titleTagText;
  const rawDescription =
    metaValues.get('og:description') ??
    metaValues.get('twitter:description') ??
    metaValues.get('description');
  const rawSiteName = metaValues.get('og:site_name');
  const rawImage =
    metaValues.get('og:image') ??
    metaValues.get('og:image:secure_url') ??
    metaValues.get('og:image:url') ??
    metaValues.get('twitter:image') ??
    metaValues.get('twitter:image:src');

  const title = normalizeText(rawTitle, MAX_TITLE_LENGTH) ?? parsedUrl.hostname;
  const description = normalizeText(rawDescription, MAX_DESCRIPTION_LENGTH);
  const siteName = normalizeText(rawSiteName, MAX_SITE_NAME_LENGTH);
  const imageUrl = resolveSafeHttpUrl(rawImage, baseUrl);
  const faviconUrl = resolveSafeHttpUrl(iconHref ?? appleTouchHref, baseUrl);

  return {
    url: baseUrl,
    hostname: parsedUrl.hostname,
    protocol: parsedUrl.protocol as 'http:' | 'https:',
    title,
    ...(description !== undefined ? { description } : {}),
    ...(siteName !== undefined ? { siteName } : {}),
    ...(imageUrl !== undefined ? { imageUrl } : {}),
    ...(faviconUrl !== undefined ? { faviconUrl } : {}),
    ...(statusCode !== undefined ? { statusCode } : {}),
    fetched: true,
  };
}

async function readLimitedResponseText(response: Response, maxBytes: number): Promise<string> {
  if (!response.body || typeof response.body.getReader !== 'function') {
    const text = await response.text();
    return text.slice(0, maxBytes);
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (totalBytes < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;

      const remaining = maxBytes - totalBytes;
      if (value.byteLength > remaining) {
        chunks.push(value.subarray(0, remaining));
        totalBytes += remaining;
        await reader.cancel().catch(() => undefined);
        break;
      }

      chunks.push(value);
      totalBytes += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return new TextDecoder('utf-8', { fatal: false }).decode(merged);
}

/**
 * Fetches bounded HTML metadata for an `http:` or `https:` URL in the main process.
 * Throws on non-http(s) URLs; gracefully falls back when network or content is unavailable.
 */
export async function fetchLinkPreview(
  rawUrl: string,
  opts?: { fetchImpl?: typeof fetch; timeoutMs?: number; maxBytes?: number },
): Promise<LinkPreviewData> {
  const parsed = parseHttpUrl(rawUrl);
  const fetchFn = opts?.fetchImpl ?? fetch;
  const timeoutMs = opts?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxBytes = opts?.maxBytes ?? DEFAULT_MAX_BYTES;

  const makeFallback = (
    target: URL = parsed,
    statusCode?: number,
  ): LinkPreviewData => ({
    url: target.toString(),
    hostname: target.hostname,
    protocol: target.protocol as 'http:' | 'https:',
    title: target.hostname,
    ...(statusCode !== undefined ? { statusCode } : {}),
    fetched: false,
  });

  try {
    const response = await fetchFn(parsed.toString(), {
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5',
      },
    });

    let effectiveUrl = parsed;
    if (response.url) {
      try {
        effectiveUrl = parseHttpUrl(response.url);
      } catch {
        return makeFallback(parsed, response.status);
      }
    }

    const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
    const isHtml =
      contentType.includes('text/html') || contentType.includes('application/xhtml+xml');
    if (!isHtml) {
      return makeFallback(effectiveUrl, response.status);
    }

    const html = await readLimitedResponseText(response, maxBytes);
    return parseHtmlLinkPreview(effectiveUrl.toString(), html, response.status);
  } catch {
    return makeFallback(parsed);
  }
}

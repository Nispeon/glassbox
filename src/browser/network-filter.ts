import type { NetworkCapture } from '../core/types.js';

const NOISY_RESOURCE_TYPES = new Set([
  'image',
  'font',
  'stylesheet',
  'script',
  'media',
  'manifest',
]);

const STATIC_ASSET_EXTENSIONS = [
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.svg',
  '.ico',
  '.woff',
  '.woff2',
  '.ttf',
  '.otf',
  '.eot',
  '.css',
  '.js',
  '.mjs',
  '.map',
];

function isNonHttpUrl(url: string): boolean {
  return url.startsWith('data:') || url.startsWith('blob:');
}

function hasStaticAssetExtension(url: string): boolean {
  try {
    const pathname = new URL(url).pathname.toLowerCase();
    return STATIC_ASSET_EXTENSIONS.some((ext) => pathname.endsWith(ext));
  } catch {
    return false;
  }
}

/**
 * Keeps API, document, and failed/error requests while filtering out successful static assets.
 */
export function shouldIncludeNetworkCapture(capture: NetworkCapture): boolean {
  if (capture.errorText) {
    return true;
  }
  if (capture.status !== undefined && capture.status >= 400) {
    return true;
  }
  if (isNonHttpUrl(capture.url)) {
    return false;
  }

  const normalizedType = capture.resourceType.toLowerCase();
  if (NOISY_RESOURCE_TYPES.has(normalizedType)) {
    return false;
  }

  if ((normalizedType === 'other' || normalizedType === '') && hasStaticAssetExtension(capture.url)) {
    return false;
  }

  return true;
}

export function filterNetworkCaptures(captures: NetworkCapture[]): NetworkCapture[] {
  return captures.filter(shouldIncludeNetworkCapture);
}

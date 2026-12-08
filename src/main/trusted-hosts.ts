const RESERVED_LOCAL_TLDS = ['.localhost', '.test', '.local', '.invalid'] as const;

function matchesPattern(hostname: string, rawPattern: string): boolean {
  const pattern = rawPattern.trim().toLowerCase();
  if (!pattern) return false;
  if (pattern.startsWith('*.')) {
    const suffix = pattern.slice(1); // includes leading dot, e.g. ".staging.internal"
    return hostname.length > suffix.length && hostname.endsWith(suffix);
  }
  return hostname === pattern;
}

/**
 * Determines whether a hostname should have local self-signed HTTPS certificates
 * automatically trusted inside Glassbox's embedded browser.
 *
 * Trusts loopback addresses (`localhost`, `127.*`, `::1`), RFC-reserved local dev TLDs
 * (`*.localhost`, `*.test`, `*.local`, `*.invalid`), plus any comma-separated hosts or
 * wildcards configured via `GLASSBOX_TRUSTED_HOSTS` (e.g. `app.dev,*.staging.internal`).
 */
export function isTrustedLocalHost(hostname: string, extraPatterns?: string): boolean {
  const lower = hostname.trim().toLowerCase();
  if (!lower) return false;

  if (
    lower === 'localhost' ||
    lower === '::1' ||
    lower === '[::1]' ||
    /^127(?:\.\d{1,3}){3}$/.test(lower)
  ) {
    return true;
  }

  for (const tld of RESERVED_LOCAL_TLDS) {
    if (lower.length > tld.length && lower.endsWith(tld)) {
      return true;
    }
  }

  if (extraPatterns) {
    for (const part of extraPatterns.split(',')) {
      if (matchesPattern(lower, part)) {
        return true;
      }
    }
  }

  return false;
}

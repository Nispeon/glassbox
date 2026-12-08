import { describe, expect, it } from 'vitest';
import { isTrustedLocalHost } from '../../src/main/trusted-hosts.js';

describe('isTrustedLocalHost', () => {
  it('trusts loopback and RFC-reserved local development hostnames by default', () => {
    expect(isTrustedLocalHost('localhost')).toBe(true);
    expect(isTrustedLocalHost('127.0.0.1')).toBe(true);
    expect(isTrustedLocalHost('127.0.1.1')).toBe(true);
    expect(isTrustedLocalHost('::1')).toBe(true);
    expect(isTrustedLocalHost('[::1]')).toBe(true);
    expect(isTrustedLocalHost('api.localhost')).toBe(true);
    expect(isTrustedLocalHost('myapp.test')).toBe(true);
    expect(isTrustedLocalHost('admin.myapp.test')).toBe(true);
    expect(isTrustedLocalHost('myapp.local')).toBe(true);
    expect(isTrustedLocalHost('preview.invalid')).toBe(true);
  });

  it('rejects public internet hostnames by default', () => {
    expect(isTrustedLocalHost('example.com')).toBe(false);
    expect(isTrustedLocalHost('github.com')).toBe(false);
    expect(isTrustedLocalHost('test.com')).toBe(false);
    expect(isTrustedLocalHost('notlocalhost')).toBe(false);
    expect(isTrustedLocalHost('evil-test.org')).toBe(false);
    expect(isTrustedLocalHost('192.168.1.50')).toBe(false);
    expect(isTrustedLocalHost('')).toBe(false);
  });

  it('supports custom hostnames and wildcards via GLASSBOX_TRUSTED_HOSTS', () => {
    const extra = 'app.dev, *.staging.internal, ACME.LAN ';

    expect(isTrustedLocalHost('app.dev', extra)).toBe(true);
    expect(isTrustedLocalHost('APP.DEV', extra)).toBe(true);
    expect(isTrustedLocalHost('api.staging.internal', extra)).toBe(true);
    expect(isTrustedLocalHost('deep.api.staging.internal', extra)).toBe(true);
    expect(isTrustedLocalHost('acme.lan', extra)).toBe(true);

    // Wildcard *.staging.internal should not match unrelated domains or bare suffix bypasses
    expect(isTrustedLocalHost('other.dev', extra)).toBe(false);
    expect(isTrustedLocalHost('notstaging.internal', extra)).toBe(false);
    expect(isTrustedLocalHost('staging.internal', extra)).toBe(false);
  });
});

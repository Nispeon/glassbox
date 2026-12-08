import { randomBytes } from 'node:crypto';
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';

export interface RuntimeConfig {
  port: number;
  token: string;
  pid: number;
}

const RuntimeConfigSchema = z.object({
  port: z.number().int().min(1).max(65535),
  token: z.string().min(1),
  pid: z.number().int().min(1),
});

/**
 * Resolves the path to the local bridge runtime config file (`bridge.json`).
 */
export function getRuntimeFilePath(runtimeDir?: string): string {
  const envDir = process.env.GLASSBOX_RUNTIME_DIR;
  const resolvedDir =
    runtimeDir ?? (envDir && envDir.length > 0 ? envDir : path.join(os.tmpdir(), 'glassbox-runtime'));
  return path.join(resolvedDir, 'bridge.json');
}

/**
 * Generates a cryptographically random 32-byte hex authentication token.
 */
export function generateAuthToken(): string {
  return randomBytes(32).toString('hex');
}

/**
 * Persists the bridge runtime configuration with restricted directory (`0o700`) and file (`0o600`) permissions.
 */
export function writeRuntimeConfig(config: RuntimeConfig, runtimeDir?: string): void {
  const validated = RuntimeConfigSchema.parse(config);
  const filePath = getRuntimeFilePath(runtimeDir);
  const dirPath = path.dirname(filePath);

  mkdirSync(dirPath, { recursive: true, mode: 0o700 });
  chmodSync(dirPath, 0o700);

  writeFileSync(filePath, `${JSON.stringify(validated, null, 2)}\n`, {
    encoding: 'utf8',
    mode: 0o600,
  });
  chmodSync(filePath, 0o600);
}

/**
 * Reads and validates the bridge runtime configuration, returning `null` if missing or invalid.
 */
export function readRuntimeConfig(runtimeDir?: string): RuntimeConfig | null {
  const filePath = getRuntimeFilePath(runtimeDir);
  try {
    const raw = readFileSync(filePath, 'utf8');
    const parsed: unknown = JSON.parse(raw);
    const result = RuntimeConfigSchema.safeParse(parsed);
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

/**
 * Safely removes the bridge runtime configuration file if it exists.
 */
export function removeRuntimeConfig(runtimeDir?: string): void {
  const filePath = getRuntimeFilePath(runtimeDir);
  try {
    rmSync(filePath, { force: true });
  } catch {
    // Best-effort cleanup during shutdown.
  }
}

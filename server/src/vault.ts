// Opens a vault database read-only, and the app's own cache next to it (never inside the vault).
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { mkdirSync, statSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { buildCache, cacheIsCurrent } from './derive.ts';

export interface Vault { path: string; db: DatabaseSync; cache: DatabaseSync; has: (table: string) => boolean }

export function openVault(dbPath: string, cacheDir = join(homedir(), '.bitacora', 'cache')): Vault {
  const path = resolve(dbPath);
  if (!existsSync(path)) throw new Error(`Vault database not found: ${path}`);
  const db = new DatabaseSync(path, { readOnly: true });
  const st = statSync(path);
  const stamp = `${st.size}:${st.mtimeMs}`;
  mkdirSync(cacheDir, { recursive: true });
  const cacheFile = join(cacheDir, createHash('sha256').update(path).digest('hex').slice(0, 16) + '.sqlite');
  const cache = new DatabaseSync(cacheFile);
  cache.exec('PRAGMA journal_mode=WAL');
  if (!cacheIsCurrent(cache, stamp)) buildCache(db, cache, stamp);
  const tables = new Set((db.prepare("SELECT name FROM sqlite_master WHERE type IN ('table','view')").all() as { name: string }[]).map(r => r.name));
  return { path, db, cache, has: t => tables.has(t) };
}

// Opens a vault database read-only, and the app's own cache next to it (never inside the vault).
// If the vault file changes while the server runs (the import pipeline rebuilt it), the next request reopens it and rebuilds the cache.
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { mkdirSync, statSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { buildCache, cacheIsCurrent } from './derive.ts';

export interface Vault { path: string; db: DatabaseSync; cache: DatabaseSync; has: (table: string) => boolean; refresh: () => void }

const stampOf = (path: string) => { const st = statSync(path); return { stamp: `${st.size}:${st.mtimeMs}`, age: Date.now() - st.mtimeMs }; };

export function openVault(dbPath: string, cacheDir = join(homedir(), '.bitacora', 'cache')): Vault {
  const path = resolve(dbPath);
  if (!existsSync(path)) throw new Error(`Vault database not found: ${path}`);
  mkdirSync(cacheDir, { recursive: true });
  const cacheFile = join(cacheDir, createHash('sha256').update(path).digest('hex').slice(0, 16) + '.sqlite');
  const cache = new DatabaseSync(cacheFile);
  cache.exec('PRAGMA journal_mode=WAL');
  let tables = new Set<string>();
  let current = '';
  const v: Vault = {
    path, cache, db: null as unknown as DatabaseSync,
    has: t => tables.has(t),
    refresh() {
      const { stamp, age } = stampOf(path);
      // wait until the file has been still for a few seconds, so a rebuild in progress is never read half-written
      if (stamp === current || (current && age < 4000)) return;
      const next = new DatabaseSync(path, { readOnly: true });
      // the import pipeline marks the vault while it rebuilds it; keep serving the previous state until it's done
      try { if ((next.prepare("SELECT value FROM _about WHERE key='build_state'").get() as { value?: string } | undefined)?.value === 'building') { next.close(); return; } } catch { /* older vaults have no marker */ }
      try { v.db?.close(); } catch { /* already closed */ }
      v.db = next;
      if (!cacheIsCurrent(cache, stamp)) buildCache(v.db, cache, stamp);
      tables = new Set((v.db.prepare("SELECT name FROM sqlite_master WHERE type IN ('table','view')").all() as { name: string }[]).map(r => r.name));
      current = stamp;
    },
  };
  v.refresh();
  return v;
}

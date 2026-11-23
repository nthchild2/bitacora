// Bitácora's local API server. The server itself is vault-kit's: it binds to 127.0.0.1 only, answers GET only and opens the vault read-only.
// It asks nothing of the outside world, with one exception a person has to switch on: street-map images (see tiles.ts).
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { openVault, serve } from 'vault-kit/server';
import { buildCache, cacheIsCurrent } from './derive.ts';
import { routes } from './api.ts';
import { startIntake } from './intake.ts';

const dbPath = process.env.VAULT_DB;
if (!dbPath) {
  console.error('Set VAULT_DB to the path of a vault database (see README).');
  process.exit(1);
}
// the cache of daily summaries lives outside the vault and is rebuilt whenever the vault file changes. Tests give their own folder
const vault = openVault(dbPath, { cacheDir: process.env.BITACORA_CACHE ?? join(homedir(), '.bitacora', 'cache'), cache: { isCurrent: cacheIsCurrent, build: (db, cache, stamp) => buildCache(db, cache, stamp) } });

serve({
  name: 'Bitácora', vault, port: Number(process.env.PORT ?? 4317), routes,
  // preview images live in a folder the vault database names; only image files inside it are served.
  // The folder is read from the vault each time, so a rebuilt vault that moved it is followed without a restart.
  folders: [{
    prefix: '/files/imaging/',
    root: v => { const row = v.has('_about') ? (v.db.prepare("SELECT value FROM _about WHERE key='imaging_previews'").get() as { value: string } | undefined) : undefined; return row?.value ? resolve(row.value) : null; },
    types: { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' },
  }],
});

// adding a lab report is a separate helper (the API above stays read-only); it needs the vault pipeline's folder. The pipeline always
// rebuilds health.sqlite in the vault's folder, so a vault under another name would never show what was added: no helper for it
if (process.env.VAULT_PIPELINE) {
  if (basename(dbPath) === 'health.sqlite') startIntake({ pipeline: resolve(process.env.VAULT_PIPELINE), vaultDir: dirname(resolve(dbPath)), port: Number(process.env.INTAKE_PORT ?? 4318) });
  else console.log(`Lab report intake is off: the pipeline rebuilds health.sqlite, and VAULT_DB names ${basename(dbPath)}.`);
}

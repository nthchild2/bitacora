// Bitácora's local API server. The server itself is vault-kit's: it binds to 127.0.0.1 only, answers GET only and opens the vault read-only.
// It asks nothing of the outside world, with one exception a person has to switch on: street-map images (see tiles.ts).
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { serve } from 'vault-kit/server';
import { buildCache, cacheIsCurrent } from './derive.ts';
import { routes } from './api.ts';
import { startIntake } from './intake.ts';
import { createVaults } from './vaults.ts';

const dbPath = process.env.VAULT_DB;
if (!dbPath) {
  console.error('Set VAULT_DB to the path of a vault database (see README).');
  process.exit(1);
}
// the cache of daily summaries lives outside the vault and is rebuilt whenever the vault file changes. Tests give their own folder
// the person's own vault opens first; the intake helper can switch the server to a vault built from exports in the app
const vaults = createVaults(dbPath, { cacheDir: process.env.BITACORA_CACHE ?? join(homedir(), '.bitacora', 'cache'), cache: { isCurrent: cacheIsCurrent, build: (db, cache, stamp) => buildCache(db, cache, stamp) } });
const vault = vaults.vault;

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

// adding a lab report or building a vault from exports is a separate helper (the API above stays read-only); it needs the vault
// pipeline's folder. The pipeline always rebuilds health.sqlite in the vault's folder, so a lab report can only be added to a vault of
// that name (the helper checks the open vault each time)
if (process.env.VAULT_PIPELINE) startIntake({ pipeline: resolve(process.env.VAULT_PIPELINE), vaults, port: Number(process.env.INTAKE_PORT ?? 4318) });

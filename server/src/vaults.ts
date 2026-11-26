// Which vault the app shows. The one VAULT_DB names is the person's own and opens at every start; vaults built from exports in the app
// live in their own folders under BITACORA_VAULTS (default ~/.bitacora/vaults), each holding health.sqlite and bitacora.json.
// Opening another vault swaps what the server reads; nothing is remembered across a restart.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { openVault, type Vault, type VaultOptions } from 'vault-kit/server';

/** What the app keeps beside a vault it built: the name given, when, and what intake read. */
export interface Built { name: string; built: string; read: string[]; left_out: string[]; home_time_zone: string }
export interface VaultInfo { id: string; name: string; path: string; own: boolean; built: string | null; read: string[] }

export const OWN = 'own';
export const vaultsDir = () => resolve(process.env.BITACORA_VAULTS ?? join(homedir(), '.bitacora', 'vaults'));

export function readBuilt(folder: string): Built | null {
  try { return JSON.parse(readFileSync(join(folder, 'bitacora.json'), 'utf8')); } catch { return null; }
}

export function createVaults(ownPath: string, options: VaultOptions) {
  let id = OWN;
  let open: Vault = openVault(ownPath, options);
  // the server keeps this one object; every property is read from whichever vault is open now
  const vault = new Proxy({} as Vault, { get: (_t, k) => Reflect.get(open, k) });

  function list(): VaultInfo[] {
    const own: VaultInfo = { id: OWN, name: 'Your vault', path: resolve(ownPath), own: true, built: null, read: [] };
    const dir = vaultsDir();
    const built = existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).filter(e => e.isDirectory() && existsSync(join(dir, e.name, 'health.sqlite')))
      .map(e => { const b = readBuilt(join(dir, e.name)); return { id: e.name, name: b?.name ?? e.name, path: join(dir, e.name, 'health.sqlite'), own: false, built: b?.built ?? null, read: b?.read ?? [] }; })
      .sort((a, b) => (b.built ?? '').localeCompare(a.built ?? '')) : [];
    return [own, ...built];
  }

  return {
    vault,
    list,
    current: () => ({ id, path: open.path }),
    /** Opens the vault of that id; false when there is none. */
    open(next: string): boolean {
      const v = list().find(x => x.id === next);
      if (!v) return false;
      if (v.id === id) return true;
      const was = open;
      open = openVault(v.path, options);
      id = v.id;
      for (const db of Object.values(was.dbs)) try { db.close(); } catch { /* already closed */ }
      try { was.cache.close(); } catch { /* already closed */ }
      return true;
    },
  };
}
export type Vaults = ReturnType<typeof createVaults>;

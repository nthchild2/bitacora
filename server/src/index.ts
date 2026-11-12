// Local API server. Binds to 127.0.0.1 only; it serves one vault, read-only.
// It asks nothing of the outside world, with one exception a person has to switch on: street-map images (see tiles.ts).
import { createServer } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { resolve, sep, extname } from 'node:path';
import { openVault } from './vault.ts';
import { routes } from './api.ts';
import { tile } from './tiles.ts';
import { volumeFile } from './volume.ts';

const dbPath = process.env.VAULT_DB;
if (!dbPath) {
  console.error('Set VAULT_DB to the path of a vault database (see README).');
  process.exit(1);
}
const port = Number(process.env.PORT ?? 4317);
const vault = openVault(dbPath);
// preview images live in a folder the vault database names; only image files inside it are served.
// The folder is read from the vault each time, so a rebuilt vault that moved it is followed without a restart.
const previewsOf = () => { const row = vault.has('_about') ? (vault.db.prepare("SELECT value FROM _about WHERE key='imaging_previews'").get() as { value: string } | undefined) : undefined; return row?.value ? resolve(row.value) : null; };
const IMG_TYPES: Record<string, string> = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };

createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  try { vault.refresh(); } catch (e) { console.error('vault refresh failed', e); }
  const previews = url.pathname.startsWith('/files/imaging/') ? previewsOf() : null;
  if (req.method === 'GET' && previews) {
    const rel = decodeURIComponent(url.pathname.slice('/files/imaging/'.length));
    const file = resolve(previews, rel);
    const type = IMG_TYPES[extname(file).toLowerCase()];
    try {
      if (!type || !(file + sep).startsWith(previews + sep) || !statSync(file).isFile()) throw new Error('not allowed');
      res.writeHead(200, { 'content-type': type, 'cache-control': 'private, max-age=86400' });
      createReadStream(file).pipe(res);
    } catch { res.writeHead(404); res.end(); }
    return;
  }
  if (req.method === 'GET' && url.pathname === '/api/volume/data') { // the values of a scan volume built earlier, as raw 16-bit numbers
    const file = volumeFile(url.searchParams.get('id') ?? '');
    if (!file) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': statSync(file).size, 'cache-control': 'private, max-age=86400' });
    createReadStream(file).pipe(res);
    return;
  }
  if (req.method === 'GET' && url.pathname === '/api/tile') {
    const n = (k: string) => Number(url.searchParams.get(k) ?? NaN);
    tile(n('z'), n('x'), n('y')).then(png => {
      if (!png) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'private, max-age=604800' });
      res.end(png);
    });
    return;
  }
  const h = routes[url.pathname];
  if (req.method !== 'GET' || !h) { res.writeHead(404, { 'content-type': 'application/json' }); res.end('{"error":"not found"}'); return; }
  const fail = (e: unknown) => { console.error(e); res.writeHead(500, { 'content-type': 'application/json' }); res.end('{"error":"server error"}'); };
  try {
    Promise.resolve(h(vault, url.searchParams)).then(answer => {
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify(answer));
    }).catch(fail);
  } catch (e) { fail(e); }
}).listen(port, '127.0.0.1', () => console.log(`Bitácora API on http://127.0.0.1:${port} (vault: ${vault.path}, read-only)`));

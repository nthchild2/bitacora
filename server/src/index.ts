// Local API server. Binds to 127.0.0.1 only; it serves one vault, read-only.
import { createServer } from 'node:http';
import { openVault } from './vault.ts';
import { routes } from './api.ts';

const dbPath = process.env.VAULT_DB;
if (!dbPath) {
  console.error('Set VAULT_DB to the path of a vault database (see README).');
  process.exit(1);
}
const port = Number(process.env.PORT ?? 4317);
const vault = openVault(dbPath);

createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const h = routes[url.pathname];
  if (req.method !== 'GET' || !h) { res.writeHead(404, { 'content-type': 'application/json' }); res.end('{"error":"not found"}'); return; }
  try {
    const body = JSON.stringify(h(vault, url.searchParams));
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(body);
  } catch (e) {
    console.error(e);
    res.writeHead(500, { 'content-type': 'application/json' }); res.end('{"error":"server error"}');
  }
}).listen(port, '127.0.0.1', () => console.log(`Bitácora API on http://127.0.0.1:${port} (vault: ${vault.path}, read-only)`));

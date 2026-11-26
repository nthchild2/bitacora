// Building a new vault from exports in the app, and switching to it. Builds the made-up person (her Apple Health export.zip is kept beside
// her folder), starts the API server (which starts the intake helper) with BITACORA_VAULTS in a temporary folder, uploads her export,
// builds a vault from it, opens it and goes back. Skipped without VAULT_PIPELINE. Nothing is written outside a temporary folder.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync, writeFileSync, readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { createServer } from 'node:net';
import { deflateRawSync } from 'node:zlib';

const ROOT = resolve(import.meta.dirname, '..');
const PIPELINE = process.env.VAULT_PIPELINE;
const skip = PIPELINE && existsSync(join(PIPELINE, 'testvault', 'make.py')) ? false : 'needs VAULT_PIPELINE (with testvault/make.py)';

const tmp = mkdtempSync(join(tmpdir(), 'bitacora-exports-test-'));
const VAULTS = join(tmp, 'vaults');
const ORIGIN = 'http://127.0.0.1:5173';
const procs = [];
const freePort = () => new Promise(ok => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const sleep = ms => new Promise(ok => setTimeout(ok, ms));

/** A zip holding the given files, stored deflated, written by hand so the test needs no zip tool. */
function zip(path, files) {
  const parts = [], dir = []; let off = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text), data = deflateRawSync(raw), n = Buffer.from(name);
    const crc = crc32(raw);
    const head = Buffer.alloc(30); head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(8, 8);
    head.writeUInt32LE(crc, 14); head.writeUInt32LE(data.length, 18); head.writeUInt32LE(raw.length, 22); head.writeUInt16LE(n.length, 26);
    const cen = Buffer.alloc(46); cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt16LE(8, 10);
    cen.writeUInt32LE(crc, 16); cen.writeUInt32LE(data.length, 20); cen.writeUInt32LE(raw.length, 24); cen.writeUInt16LE(n.length, 28); cen.writeUInt32LE(off, 42);
    parts.push(head, n, data); dir.push(cen, n); off += 30 + n.length + data.length;
  }
  const d = Buffer.concat(dir), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(dir.length / 2, 8); end.writeUInt16LE(dir.length / 2, 10); end.writeUInt32LE(d.length, 12); end.writeUInt32LE(off, 16);
  writeFileSync(path, Buffer.concat([...parts, d, end]));
  return path;
}
function crc32(b) { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1)); } return ~c >>> 0; }

let api, intake, exportZip;
before(async () => {
  if (skip) return;
  const dbPath = execFileSync('python3', ['-I', join(PIPELINE, 'testvault', 'make.py'), join(tmp, 'person')],
    { env: { ...process.env, QUIET: '1', VAULT_RECORD: '', VAULT_DB: '' }, encoding: 'utf8' }).trim().split('\n').pop();
  exportZip = join(dirname(dirname(dbPath)), 'given', 'export.zip');
  const [p, ip] = [await freePort(), await freePort()];
  api = `http://127.0.0.1:${p}`; intake = `http://127.0.0.1:${ip}`;
  const proc = spawn(process.execPath, ['src/index.ts'], { cwd: join(ROOT, 'server'), stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, VAULT_RECORD: '', VAULT_DB: dbPath, VAULT_PIPELINE: join(dirname(dirname(dbPath)), 'code'), BITACORA_VAULTS: VAULTS,
      PORT: String(p), INTAKE_PORT: String(ip), BITACORA_CACHE: join(tmp, 'cache') } });
  proc.log = ''; proc.stdout.on('data', d => { proc.log += d; }); proc.stderr.on('data', d => { proc.log += d; });
  procs.push(proc);
  for (const url of [`${api}/api/labs`, `${intake}/nothing`]) {
    for (const end = Date.now() + 60_000; ;) {
      if (proc.exitCode !== null) throw new Error(`the server stopped\n${proc.log}`);
      try { await fetch(url); break; } catch { /* not up yet */ }
      if (Date.now() > end) throw new Error(`${url} did not answer\n${proc.log}`);
      await sleep(250);
    }
  }
});
after(() => { for (const p of procs) p.kill(); rmSync(tmp, { recursive: true, force: true }); });

const post = (path, body, headers = {}) => fetch(`${intake}${path}`, { method: 'POST', headers: { Origin: ORIGIN, ...headers }, body });
const upload = async (file, batch, name) => post(`/intake/exports/file${batch ? `?batch=${batch}` : ''}`, await readFile(file), { 'X-File-Name': encodeURIComponent(name ?? file.split('/').pop()) });
const asJson = (path, q) => post(path, JSON.stringify(q), { 'Content-Type': 'application/json' });
async function settle() {
  for (const end = Date.now() + 5 * 60_000; Date.now() < end; await sleep(1000)) {
    const s = await (await post('/intake/exports/status')).json();
    if (s.state !== 'running') return s;
  }
  throw new Error('the build did not finish');
}
const labCount = async () => (await (await fetch(`${api}/api/labs`, { cache: 'no-store' })).json()).points?.length ?? 0;

test('a file that is not an export is refused and not kept', { skip }, async () => {
  const r = await upload(zip(join(tmp, 'photos.zip'), { 'IMG_0001.jpg': 'x' }));
  assert.equal(r.status, 422);
  assert.match((await r.json()).error, /photos\.zip: not an Apple Health export/);
  assert.equal(readdirSync(join(tmpdir(), 'bitacora-intake')).filter(d => d.startsWith('exports-')).some(d => existsSync(join(tmpdir(), 'bitacora-intake', d, 'photos.zip'))), false);
  assert.equal((await post('/intake/exports/file', 'x', { Origin: 'https://example.com' })).status, 403);
});

test('a card alone asks for a time zone, and leaves no vault behind', { skip }, async () => {
  const r = await upload(zip(join(tmp, 'card.zip'), { 'STR.edf': 'x', 'DATALOG/20260101/a_PLD.edf': 'x' }));
  assert.equal(r.status, 200, await r.clone().text());
  const { batch, file } = await r.json();
  assert.deepEqual([file.kind, file.label], ['cpap', 'CPAP card']);
  // a second card and older summary copies join it: intake reads the newest card and fills older nights from the rest
  const second = await upload(zip(join(tmp, 'card2.zip'), { 'SD/STR.edf': 'x', 'SD/DATALOG/20250101/a_PLD.edf': 'x' }), batch);
  assert.equal(second.status, 200, await second.clone().text());
  const copies = await upload(zip(join(tmp, 'copies.zip'), { 'cpap-earlier/STR-2025-06-01.edf': 'x' }), batch);
  assert.equal(copies.status, 422, 'a copy whose header cannot be read is refused');
  assert.equal((await asJson('/intake/exports/build', { batch, name: 'Card only' })).status, 202);
  const s = await settle();
  assert.equal(s.state, 'failed');
  assert.equal(s.needs, 'tz');
  assert.equal(existsSync(join(VAULTS, 'card-only')), false);
  assert.equal((await asJson('/intake/exports/build', { batch, name: 'Card only', tz: 'not a zone' })).status, 400);
});

test('an export builds a new vault, which can be opened and left', { skip }, async () => {
  const own = await labCount();
  assert.ok(own > 0, 'the made-up person has lab results');
  const r = await upload(exportZip);
  assert.equal(r.status, 200, await r.clone().text());
  const { batch, file } = await r.json();
  assert.equal(file.kind, 'apple');
  // a second Apple export in the same batch is refused
  const twin = await upload(exportZip, batch, 'again.zip');
  assert.equal(twin.status, 409);
  assert.equal((await asJson('/intake/exports/build', { batch, name: '' })).status, 400);
  const started = await asJson('/intake/exports/build', { batch, name: 'Ana Test' });
  assert.equal(started.status, 202, await started.clone().text());
  assert.equal((await asJson('/intake/exports/build', { batch, name: 'Again' })).status, 409, 'one build at a time');
  const s = await settle();
  assert.equal(s.state, 'done', JSON.stringify(s));
  assert.equal(s.step, s.steps);
  assert.equal(s.result.id, 'ana-test');
  assert.ok(existsSync(join(VAULTS, 'ana-test', 'health.sqlite')));
  assert.equal((await asJson('/intake/exports/build', { batch, name: 'Ana Test' })).status, 404, 'the uploads are gone once built');

  const list = await (await post('/intake/vaults')).json();
  assert.equal(list.current, 'own');
  assert.deepEqual(list.vaults.map(v => [v.id, v.name]), [['own', 'Your vault'], ['ana-test', 'Ana Test']]);
  assert.match(list.vaults[1].read[0], /^Apple Health export of /);

  assert.equal((await asJson('/intake/vaults/open', { id: 'ana-test' })).status, 200);
  assert.equal(await labCount(), 0, 'the new vault holds only what the export gave');
  assert.equal((await asJson('/intake/vaults/open', { id: 'nope' })).status, 404);
  assert.equal((await asJson('/intake/vaults/open', { id: 'own' })).status, 200);
  assert.equal(await labCount(), own);
  assert.equal((await asJson('/intake/exports/build', { batch: 'x', name: 'Ana Test' })).status, 400);
});

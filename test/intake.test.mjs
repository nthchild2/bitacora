// The intake helper: takes a lab report PDF and hands it to the vault pipeline's command. Builds the made-up person, starts the API
// server (which starts the helper) on free ports, and posts PDFs to it. Skipped without VAULT_PIPELINE or macOS's cupsfilter.
// Nothing is written outside a temporary folder.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync, writeFileSync, cpSync, readdirSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { createServer } from 'node:net';
import { createHash } from 'node:crypto';

const ROOT = resolve(import.meta.dirname, '..');
const PIPELINE = process.env.VAULT_PIPELINE;
const can = (() => { try { execFileSync('which', ['cupsfilter'], { stdio: 'ignore' }); return !!PIPELINE && existsSync(join(PIPELINE, 'testvault', 'make.py')); } catch { return false; } })();
const skip = can ? false : 'needs VAULT_PIPELINE (with testvault/make.py) and cupsfilter';

const tmp = mkdtempSync(join(tmpdir(), 'bitacora-intake-test-'));
const procs = [];
const freePort = () => new Promise(ok => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const sleep = ms => new Promise(ok => setTimeout(ok, ms));
const ORIGIN = 'http://127.0.0.1:5173';
const REPORT = ['LABORATORIO DE ANALISIS CLINICOS', 'Fecha Toma: 15/11/2026 08:10:00AM', 'QUIMICA CLINICA', '+INSULINA EN SUERO 10.50 uU/mL 2.60 - 24.90',
  'COLESTEROL HDL 41.0 mg/dL 40.0 - 60.0', 'COLESTEROL TOTAL 182.0 mg/dL 0.0 - 200.0', 'FERRITINA 80.00 ug/L 30.00 - 400.00', 'MIOGLOBINA 30.0 ng/mL 0.0 - 70.0'];

function pdf(name, lines) {
  const txt = join(tmp, name + '.txt'), out = join(tmp, name + '.pdf');
  writeFileSync(txt, lines.join('\n\n') + '\n');
  writeFileSync(out, execFileSync('cupsfilter', ['-m', 'application/pdf', txt], { stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 50e6 }));
  return out;
}

let proc, api, intake, dbPath;
let reportPdf, emptyPdf;
// a record folder the server's own environment names (VAULT_RECORD): the helper must never let the pipeline write there
let decoy, decoyBefore;
const snapshot = dir => Object.fromEntries(readdirSync(dir, { recursive: true, withFileTypes: true }).filter(e => e.isFile())
  .map(e => { const p = join(e.parentPath, e.name); return [p, createHash('sha256').update(readFileSync(p)).digest('hex')]; }));

before(async () => {
  if (skip) return;
  dbPath = execFileSync('python3', ['-I', join(PIPELINE, 'testvault', 'make.py'), join(tmp, 'person')],
    { env: { ...process.env, QUIET: '1', VAULT_RECORD: '', VAULT_DB: '' }, encoding: 'utf8' }).trim().split('\n').pop();
  const [p, ip] = [await freePort(), await freePort()];
  api = `http://127.0.0.1:${p}`; intake = `http://127.0.0.1:${ip}`;
  decoy = join(tmp, 'decoy-record'); cpSync(join(dirname(dbPath), 'record'), decoy, { recursive: true }); decoyBefore = snapshot(decoy);
  // the server is started where VAULT_RECORD names another record (the decoy); the add must still go to the test person's own
  proc = spawn(process.execPath, ['src/index.ts'], { cwd: join(ROOT, 'server'), stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, VAULT_RECORD: decoy, VAULT_DB: dbPath, VAULT_PIPELINE: join(dirname(dirname(dbPath)), 'code'), PORT: String(p), INTAKE_PORT: String(ip), BITACORA_CACHE: join(tmp, 'cache') } });
  proc.log = '';
  proc.stdout.on('data', d => { proc.log += d; }); proc.stderr.on('data', d => { proc.log += d; });
  procs.push(proc);
  for (const url of [`${api}/api/labs`, `${intake}/nothing`]) {
    const end = Date.now() + 60_000;
    for (;;) {
      if (proc.exitCode !== null) throw new Error(`the server stopped\n${proc.log}`);
      try { await fetch(url); break; } catch { /* not up yet */ }
      if (Date.now() > end) throw new Error(`${url} did not answer\n${proc.log}`);
      await sleep(250);
    }
  }
  reportPdf = pdf('report', REPORT);
  emptyPdf = pdf('empty', ['x']);
});

after(() => { for (const p of procs) p.kill(); rmSync(tmp, { recursive: true, force: true }); });

const review = async (body, { origin = ORIGIN, name = 'report.pdf', query = '' } = {}) =>
  fetch(`${intake}/intake/lab-report/review${query}`, { method: 'POST', headers: { Origin: origin, 'X-File-Name': name, 'Content-Type': 'application/pdf' }, body });
const add = async body =>
  fetch(`${intake}/intake/lab-report/add`, { method: 'POST', headers: { Origin: ORIGIN, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

test('review reads the report', { skip }, async () => {
  const r = await review(await readFile(reportPdf));
  assert.equal(r.status, 200, await r.clone().text());
  const j = await r.json();
  assert.equal(typeof j.id, 'string');
  assert.equal(j.date, '2026-11-15');
  assert.deepEqual(j.read.map(x => x.key).sort(), ['chol', 'ferritin', 'hdl', 'insulin']);
});

test('review refuses what it should', { skip }, async () => {
  const body = await readFile(reportPdf);
  assert.equal((await review(body, { origin: 'https://example.com' })).status, 403);
  assert.equal((await review('hello')).status, 400);
  const big21 = Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(21 * 1024 * 1024)]);
  assert.equal((await review(big21)).status, 413);
  const e = await review(await readFile(emptyPdf));
  assert.equal(e.status, 422, await e.clone().text());
  assert.ok((await e.json()).error);
  assert.equal((await fetch(`${intake}/intake/other`, { method: 'POST', headers: { Origin: ORIGIN } })).status, 404);
  assert.equal((await add({ id: 'nope', date: '2026-11-15' })).status, 404);
});

test('add puts the report in the vault, once', { skip }, async () => {
  const body = await readFile(reportPdf);
  const j = await (await review(body)).json();
  const r = await add({ id: j.id, date: j.date });
  assert.equal(r.status, 200, await r.clone().text());
  const done = await r.json();
  assert.equal(done.added, 4);
  assert.deepEqual(done.not_added, []);
  assert.deepEqual(snapshot(decoy), decoyBefore, 'the add wrote to the record VAULT_RECORD names');
  // the API reopens the vault once the file has been still for a few seconds
  const end = Date.now() + 60_000;
  let hit = null;
  while (!hit && Date.now() < end) {
    const labs = await (await fetch(`${api}/api/labs`)).json();
    hit = labs.points?.find(p => p.source_file === 'report.pdf' && /ferritin/i.test(p.metric) && p.value === 80);
    if (!hit) await sleep(1000);
  }
  assert.ok(hit, 'the new ferritin value never reached /api/labs');
  const again = await (await review(body)).json();
  assert.equal(again.known, true);
  const dup = await add({ id: again.id, date: again.date });
  assert.equal(dup.status, 422);
  assert.ok((await dup.json()).error);
  // the same file under a name with accents and parentheses, as a browser sends it: known, as the report it repeats
  const renamed = await review(body, { name: encodeURIComponent('Química (1).pdf') });
  assert.equal(renamed.status, 200, await renamed.clone().text());
  const rj = await renamed.json();
  assert.deepEqual([rj.name, rj.known, rj.same_as], ['Química (1).pdf', true, 'report.pdf']);
  assert.equal((await add({ id: rj.id, date: rj.date })).status, 422);
  assert.deepEqual(snapshot(decoy), decoyBefore);
});

test('no lab reports for a vault the pipeline does not rebuild', { skip }, async () => {
  // the pipeline always rebuilds <folder>/health.sqlite: for a vault under another name the helper refuses lab reports and says why
  const other = join(tmp, 'other', 'mine.sqlite');
  cpSync(dbPath, other);
  if (existsSync(dbPath + '-wal')) cpSync(dbPath + '-wal', other + '-wal');
  const [p, ip] = [await freePort(), await freePort()];
  const q = spawn(process.execPath, ['src/index.ts'], { cwd: join(ROOT, 'server'), stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, VAULT_RECORD: decoy, VAULT_DB: other, VAULT_PIPELINE: join(dirname(dirname(dbPath)), 'code'), PORT: String(p), INTAKE_PORT: String(ip), BITACORA_CACHE: join(tmp, 'cache-other') } });
  q.log = ''; q.stdout.on('data', d => { q.log += d; }); q.stderr.on('data', d => { q.log += d; });
  procs.push(q);
  const end = Date.now() + 60_000;
  for (;;) {
    try { await fetch(`http://127.0.0.1:${p}/api/labs`); break; } catch { /* not up yet */ }
    if (q.exitCode !== null || Date.now() > end) throw new Error(`the server did not start\n${q.log}`);
    await sleep(250);
  }
  let r;
  for (const end2 = Date.now() + 30_000; ;) {
    try { r = await fetch(`http://127.0.0.1:${ip}/intake/lab-report/review`, { method: 'POST', headers: { Origin: ORIGIN, 'Content-Type': 'application/pdf' }, body: await readFile(reportPdf) }); break; }
    catch { if (Date.now() > end2) throw new Error(`the helper did not start\n${q.log}`); await sleep(250); }
  }
  assert.equal(r.status, 409);
  assert.match((await r.json()).error, /the pipeline rebuilds health\.sqlite, and this vault is mine\.sqlite/);
});

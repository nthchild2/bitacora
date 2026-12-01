// Opens every screen on the test vaults. The pipeline builds two: a made-up person with realistic data (testvault/make.py) and a person
// with no data at all. For each, this starts the API server on it, asks every request the screens make, and opens every screen in
// headless Chrome. A request that fails, or a screen that crashes or shows nothing, fails the test.
//
//   npm test           the two test vaults. VAULT_PIPELINE in .env names the pipeline's folder
//   npm run test:own   also the vault named by VAULT_DB, with its usual cache
//
// Nothing is written outside a temporary folder, except the web app's build in web/dist.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync, readFileSync, writeFileSync, copyFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { createServer } from 'node:net';
import { DatabaseSync } from 'node:sqlite';

const ROOT = resolve(import.meta.dirname, '..');
const PIPELINE = process.env.VAULT_PIPELINE;
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
// every screen App.tsx routes to, read from its source so a new screen is opened without editing this list
const SCREENS = [...new Set([...readFileSync(join(ROOT, 'web/src/App.tsx'), 'utf8').matchAll(/route\.path === '(\/[^']+)'/g)].map(m => m[1]))];
const CRASHED = "This screen couldn't be shown", NOT_FOUND = 'There is no screen at this address';
const PLAIN = ['activity', 'appointments', 'attention', 'body', 'claims', 'data', 'documents', 'heart', 'history-check', 'imaging', 'imported', 'insights', 'labs',
  'medications', 'metrics', 'mind', 'notes', 'overview', 'profile', 'replay', 'sleep', 'sources', 'spans', 'studies', 'summary', 'timeline',
  'vault', 'visit', 'volumes', 'workouts'].map(p => `/api/${p}`);

const tmp = mkdtempSync(join(tmpdir(), 'bitacora-test-'));
const procs = [];
const freePort = () => new Promise(ok => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const sleep = ms => new Promise(ok => setTimeout(ok, ms));

function start(cmd, args, opts) {
  const p = spawn(cmd, args, { ...opts, stdio: ['ignore', 'pipe', 'pipe'] });
  p.log = '';
  p.stdout.on('data', d => { p.log += d; }); p.stderr.on('data', d => { p.log += d; });
  procs.push(p);
  return p;
}

async function waitFor(url, proc, ms = 600_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (proc.exitCode !== null) throw new Error(`${url}: the process stopped\n${proc.log}`);
    try { const r = await fetch(url); if (r.ok) return; } catch { /* not up yet */ }
    await sleep(250);
  }
  throw new Error(`${url} did not answer\n${proc.log}`);
}

async function get(base, path) {
  const r = await fetch(base + path);
  const body = await r.text();
  let json = null;
  try { json = JSON.parse(body); } catch { /* a file or a picture */ }
  return { status: r.status, json };
}

/** Every request the screens make, with the parameters taken from the vault and from the API's own answers. */
async function requests(base, dbPath) {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const has = t => !!db.prepare("SELECT 1 FROM sqlite_master WHERE name = ?").get(t);
  const first = (sql) => { try { return Object.values(db.prepare(sql).get() ?? {})[0] ?? null; } catch { return null; } };
  const night = has('sleep_stages') ? first('SELECT max(night) FROM sleep_stages') ?? first("SELECT max(substr(start, 1, 10)) FROM records WHERE type = 'SleepAnalysis'") : null;
  const day = first("SELECT max(substr(start, 1, 10)) FROM records WHERE type = 'HeartRate'") ?? '2026-01-01';
  const doc = has('documents') ? first('SELECT file FROM documents ORDER BY date DESC') : null;
  const ecg = has('ecg') ? first('SELECT min(id) FROM ecg') : null;
  db.close();
  const list = [...PLAIN, `/api/heart/beats?d=${day}`, `/api/activity/fit-day?d=${day}`, `/api/timeline?q=glucose`];
  if (night) list.push(`/api/sleep/night?d=${night}`, `/api/sleep/breath?d=${night}`);
  if (doc) list.push(`/api/doc?file=${encodeURIComponent(doc)}`);
  if (ecg) list.push(`/api/ecg?id=${ecg}`);
  const metrics = (await get(base, '/api/metrics')).json ?? [];
  for (let i = 0; i < metrics.length; i += 25) list.push(`/api/series?ids=${encodeURIComponent(metrics.slice(i, i + 25).map(m => m.id).join(','))}`);
  const ws = (await get(base, '/api/workouts')).json;
  for (const w of (Array.isArray(ws) ? ws : ws?.workouts ?? []).slice(0, 3)) list.push(`/api/workout?id=${encodeURIComponent(w.id)}`);
  const tables = (await get(base, '/api/data')).json;
  for (const t of (Array.isArray(tables) ? tables : tables?.tables ?? [])) list.push(`/api/data/rows?t=${encodeURIComponent(t.name ?? t)}&limit=50`);
  return list;
}

/** The page as Chrome draws it once its requests have settled, and what it wrote to the console. */
function open(url, profile) {
  return new Promise((ok, fail) => {
    const p = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', `--user-data-dir=${profile}`,
      '--virtual-time-budget=30000', '--enable-logging=stderr', '--v=0', '--dump-dom', url], { stdio: ['ignore', 'pipe', 'pipe'] });
    let dom = '', log = '';
    p.stdout.on('data', d => { dom += d; }); p.stderr.on('data', d => { log += d; });
    const timer = setTimeout(() => { p.kill('SIGKILL'); fail(new Error(`${url}: Chrome did not finish`)); }, 120_000);
    p.on('close', () => { clearTimeout(timer); ok({ dom, console: log.split('\n').filter(l => /CONSOLE|Uncaught/.test(l)) }); });
  });
}

let webDist = false;
before(() => {
  assert.ok(PIPELINE && existsSync(join(PIPELINE, 'testvault', 'make.py')), 'Set VAULT_PIPELINE in .env to the folder of the vault pipeline (it holds testvault/make.py)');
  execFileSync('npm', ['run', 'build', '-w', 'web'], { cwd: ROOT, stdio: 'ignore' });   // typechecks the web app too
  webDist = true;
});
after(() => { for (const p of procs) if (p.exitCode === null) p.kill('SIGTERM'); rmSync(tmp, { recursive: true, force: true }); });

const vaults = [
  { name: 'made-up person', build: [], said: true },
  { name: 'person with no data', build: ['--empty'] },
  ...(process.env.TEST_OWN_VAULT ? [{ name: 'own vault', path: process.env.VAULT_DB, ownCache: true }] : []),
];

for (const v of vaults) {
  test(`every request and every screen: ${v.name}`, async t => {
    const dbPath = v.path ?? execFileSync('python3', ['-I', join(PIPELINE, 'testvault', 'make.py'), join(tmp, v.name.replace(/\W+/g, '-')), ...v.build],
      { env: { ...process.env, QUIET: '1', VAULT_RECORD: '', VAULT_DB: '' }, encoding: 'utf8' }).trim().split('\n').pop();
    if (v.said) {
      // something she said in About you that her record says otherwise (when the iron ended): listed on Documents, and it has no file
      const person = dirname(dbPath), code = join(dirname(person), 'code');
      writeFileSync(join(person, 'record', 'confirmed.json'), JSON.stringify({ schema: 1, documents: [], cleared_orders: [], answers: [
        { seq: 1, kind: 'fill', entry: { kind: 'medication', key: 'ferrous sulfate' }, field: 'stop', value: '2026-08-31', said: '2026-11-26' },
        // and a medicine she takes now without knowing since when: every screen that lists what she takes has to show it with no date
        { seq: 2, kind: 'answer', section: 'medicines', said: '2026-11-26', choices: [{ n: 0, take: true }],
          proposals: [{ n: 0, kind: 'medication', fields: { name: 'Losartan', dose: '50 mg', still: 'yes' }, approx: [], quote: 'q', compare: 'new' }] },
        { seq: 3, kind: 'close', entry: { kind: 'medication', key: 'losartan' }, field: 'start', how: 'unknown', said: '2026-11-26' }] }));
      execFileSync('python3', ['-I', join(code, 'loaders', 'build_db.py'), 'record', 'sources', 'fts'], { cwd: person, stdio: 'ignore', env: { ...process.env, VAULT_HOME: person, VAULT_RECORD: '', VAULT_DB: '' } });
    }
    const port = await freePort(), webPort = await freePort(), intakePort = await freePort();
    const base = `http://127.0.0.1:${port}`;
    const env = { ...process.env, VAULT_DB: dbPath, PORT: String(port), INTAKE_PORT: String(intakePort), ...(v.ownCache ? {} : { BITACORA_CACHE: join(tmp, 'cache') }) };
    const server = start(process.execPath, ['src/index.ts'], { cwd: join(ROOT, 'server'), env });
    await waitFor(`${base}/api/overview`, server);

    await t.test('every request answers', async () => {
      const failed = [];
      for (const path of await requests(base, dbPath)) {
        const r = await get(base, path);
        if (r.status !== 200) failed.push(`${r.status} ${path}`);
      }
      assert.deepEqual(failed, [], `requests that failed:\n${failed.join('\n')}\n\nserver output:\n${server.log.slice(-4000)}`);
    });

    if (v.said) await t.test('a medicine taken now with no start is among what she takes', async () => {
      assert.ok((await get(base, '/api/summary')).json.current.some(c => c.name === 'Losartan 50 mg' && c.since === null));
    });

    if (v.said) await t.test('what she said against her record is listed to settle, with no file', async () => {
      assert.deepEqual((await get(base, '/api/documents')).json.settle, [{ kind: 'medication', topic: 'Ferrous sulfate 325 mg', onFile: '2026-07-16', document: '2026-08-31', file: null }]);
    });

    if (v.name === 'made-up person') await t.test('notes: calculated and hand-written, in one list', async () => {
      const att = (await get(base, '/api/attention')).json;
      const calc = att.notes.filter(n => n.kind === 'calculated');
      const line = (group, id) => calc.find(n => n.group === group)?.lines.find(l => l.id === id);
      assert.equal(calc.find(n => n.group === 'Hormones')?.level, 'follow');
      assert.ok(line('Hormones', 'lab:tsh'), 'a Hormones note with TSH');
      assert.equal(line('Hormones', 'lab:tsh').kind, 'out');
      assert.equal(line('Hormones', 'lab:tsh').streak, 2);
      assert.ok(calc.find(n => n.group === 'Lipids'), 'a Lipids note');
      assert.equal(line('Lipids', 'lab:ldl')?.kind, 'out');
      assert.equal(line('Lipids', 'lab:ldl')?.streak, 3);
      assert.equal(line('Lipids', 'lab:chol')?.kind, 'back');
      for (const title of ['Thyroid nodule, 4 mm', 'Repeat TSH and free T4']) {
        const n = att.notes.find(x => x.kind === 'hand' && x.title === title);
        assert.ok(n, title);
        assert.equal(n.newer_since, null, title);
      }
      assert.ok(att.decisions.length > 0);
      assert.deepEqual((await get(base, '/api/overview')).json.followups, att.notes);
      assert.deepEqual((await get(base, '/api/visit')).json.followups, att.notes);
    });

    await t.test('every screen opens', { skip: !existsSync(CHROME) && 'Chrome not found; set CHROME to its path' }, async () => {
      assert.ok(webDist);
      const web = start('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', String(webPort), '--strictPort'],
        { cwd: join(ROOT, 'web'), env: { ...process.env, BITACORA_API: base, BITACORA_INTAKE: `http://127.0.0.1:${intakePort}` } });   // never the running app's helper
      await waitFor(`http://127.0.0.1:${webPort}/`, web);
      const failed = [];
      const queue = [...SCREENS];
      await Promise.all(Array.from({ length: 4 }, async (_, i) => {
        for (let s; (s = queue.shift());) {
          const { dom, console: lines } = await open(`http://127.0.0.1:${webPort}/#${s}`, join(tmp, `chrome-${v.name.length}-${i}`));
          const errors = lines.filter(l => /Uncaught|Error|error/.test(l) && !/favicon/.test(l));
          if (dom.includes(CRASHED)) failed.push(`${s}: crashed: ${(dom.split(CRASHED)[1] ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300)}`);
          else if (dom.includes(NOT_FOUND)) failed.push(`${s}: not found`);
          else if (!/<h1[\s>]/.test(dom)) failed.push(`${s}: showed no heading`);
          if (errors.length) failed.push(`${s}: console: ${errors.slice(0, 3).join(' | ').slice(0, 400)}`);
        }
      }));
      assert.deepEqual(failed, [], `screens that failed:\n${failed.join('\n')}`);
    });

    server.kill('SIGTERM');
  });
}

test('a vault built before the notes were computed still answers', async () => {
  const dir = join(tmp, 'old-vault');
  const built = execFileSync('python3', ['-I', join(PIPELINE, 'testvault', 'make.py'), join(tmp, 'old-vault-base')],
    { env: { ...process.env, QUIET: '1', VAULT_RECORD: '', VAULT_DB: '' }, encoding: 'utf8' }).trim().split('\n').pop();
  mkdirSync(dir, { recursive: true });
  const dbPath = join(dir, 'vault.sqlite');
  copyFileSync(built, dbPath);                      // alter the copy, never the vault the other tests use
  const db = new DatabaseSync(dbPath);
  db.exec('ALTER TABLE followups DROP COLUMN about; ALTER TABLE followups DROP COLUMN as_of; DROP TABLE lab_tests');
  db.close();
  const port = await freePort(), intakePort = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const server = start(process.execPath, ['src/index.ts'], { cwd: join(ROOT, 'server'),
    env: { ...process.env, VAULT_DB: dbPath, PORT: String(port), INTAKE_PORT: String(intakePort), BITACORA_CACHE: join(dir, 'cache') } });
  try {
    await waitFor(`${base}/api/overview`, server);
    const att = await get(base, '/api/attention');
    assert.equal(att.status, 200, server.log.slice(-2000));
    assert.ok(att.json.notes.some(n => n.kind === 'calculated'));
    assert.ok(att.json.notes.filter(n => n.kind === 'hand').every(n => n.newer_since === null));
    for (const path of ['/api/overview', '/api/visit']) assert.equal((await get(base, path)).status, 200, path);
  } finally { server.kill('SIGTERM'); }
});

test('newer results since a note was written are flagged, strictly after its date', async () => {
  const dir = join(tmp, 'newer-vault');
  const built = execFileSync('python3', ['-I', join(PIPELINE, 'testvault', 'make.py'), join(tmp, 'newer-vault-base')],
    { env: { ...process.env, QUIET: '1', VAULT_RECORD: '', VAULT_DB: '' }, encoding: 'utf8' }).trim().split('\n').pop();
  mkdirSync(dir, { recursive: true });
  const dbPath = join(dir, 'vault.sqlite');
  copyFileSync(built, dbPath);                      // alter the copy, never the vault the other tests use
  const db = new DatabaseSync(dbPath);
  db.exec("UPDATE followups SET as_of = '2026-06-01' WHERE title = 'Repeat TSH and free T4'");
  db.close();
  const port = await freePort(), intakePort = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const server = start(process.execPath, ['src/index.ts'], { cwd: join(ROOT, 'server'),
    env: { ...process.env, VAULT_DB: dbPath, PORT: String(port), INTAKE_PORT: String(intakePort), BITACORA_CACHE: join(dir, 'cache') } });
  try {
    await waitFor(`${base}/api/overview`, server);
    const { notes } = (await get(base, '/api/attention')).json;
    assert.equal(notes.find(n => n.title === 'Repeat TSH and free T4')?.newer_since, '2026-06-01');
    assert.equal(notes.find(n => n.title === 'Thyroid nodule, 4 mm')?.newer_since, null);
  } finally { server.kill('SIGTERM'); }
});

test('a malformed list in the vault does not take the notes down', async () => {
  const dir = join(tmp, 'badjson-vault');
  const built = execFileSync('python3', ['-I', join(PIPELINE, 'testvault', 'make.py'), join(tmp, 'badjson-vault-base')],
    { env: { ...process.env, QUIET: '1', VAULT_RECORD: '', VAULT_DB: '' }, encoding: 'utf8' }).trim().split('\n').pop();
  mkdirSync(dir, { recursive: true });
  const dbPath = join(dir, 'vault.sqlite');
  copyFileSync(built, dbPath);                      // alter the copy, never the vault the other tests use
  const db = new DatabaseSync(dbPath);
  db.exec("UPDATE followups SET about = 'not json' WHERE title = 'Repeat TSH and free T4'; UPDATE lab_tests SET inputs = '{' WHERE key = (SELECT key FROM lab_tests WHERE inputs IS NOT NULL LIMIT 1)");
  db.close();
  const port = await freePort(), intakePort = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const server = start(process.execPath, ['src/index.ts'], { cwd: join(ROOT, 'server'),
    env: { ...process.env, VAULT_DB: dbPath, PORT: String(port), INTAKE_PORT: String(intakePort), BITACORA_CACHE: join(dir, 'cache') } });
  try {
    await waitFor(`${base}/api/overview`, server);
    const att = await get(base, '/api/attention');
    assert.equal(att.status, 200, server.log.slice(-2000));
    assert.equal(att.json.notes.find(n => n.title === 'Repeat TSH and free T4')?.newer_since, null);
    assert.ok(att.json.notes.some(n => n.kind === 'calculated'));
    for (const path of ['/api/overview', '/api/visit']) assert.equal((await get(base, path)).status, 200, path);
  } finally { server.kill('SIGTERM'); }
});

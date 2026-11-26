// The intake helper reads a medical document with the vault pipeline's read_document.py: a review, an add with the person's choices, an
// order cleared, and an upload cancelled; and the API returns what that adds (a course's dose, the orders, entries to settle). Builds the
// made-up person, starts the API server (which starts the helper) on free ports with a fixed reading in place of Apple's model, and posts
// PDFs and a photo to it. Skipped without VAULT_PIPELINE or macOS's cupsfilter. Nothing is written outside a temporary folder.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, existsSync, writeFileSync, readFileSync, readdirSync, cpSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { createServer } from 'node:net';
import { createHash } from 'node:crypto';

const ROOT = resolve(import.meta.dirname, '..');
const PIPELINE = process.env.VAULT_PIPELINE;
const can = (() => { try { execFileSync('which', ['cupsfilter'], { stdio: 'ignore' }); return !!PIPELINE && existsSync(join(PIPELINE, 'testvault', 'make.py')); } catch { return false; } })();
const skip = can ? false : 'needs VAULT_PIPELINE (with testvault/make.py) and cupsfilter';

const tmp = mkdtempSync(join(tmpdir(), 'bitacora-documents-test-'));
const UPLOADS = join(tmpdir(), 'bitacora-intake');
const procs = [];
const freePort = () => new Promise(ok => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const sleep = ms => new Promise(ok => setTimeout(ok, ms));
const ORIGIN = 'http://127.0.0.1:5173';
const DAY = '2026-11-15';
// (a PDF with under 100 characters of its own text is read as a scan, with text recognition: each text here has more)
const RX = ['Receta médica. Fecha: 15/11/2026. Dra. Laura Méndez Ortiz, medicina interna.', 'Levotiroxina 25 µg en ayunas cada 24 h.', 'Holter de 24 hrs.', 'Apendicectomía el 12/03/2009.'];
// what the fixed reader answers for RX: each proposal quoting its words in the text, and one that isn't there
const READING = { available: true, reason: null, chunks: [{ ok: true,
  doc: { kind: 'prescription', date: DAY, author: 'Dra. Laura Méndez Ortiz', title: 'Receta médica' },
  proposals: [
    { kind: 'medication', name: 'Levotiroxina', dose: '25 µg', howOften: 'cada 24 h', quote: 'Levotiroxina 25 µg en ayunas cada 24 h' },
    { kind: 'order', test: 'Holter de 24 hrs', quote: 'Holter de 24 hrs' },
    { kind: 'procedure', name: 'Apendicectomía', date: '12/03/2009', quote: 'Apendicectomía el 12/03/2009' },
    { kind: 'medication', name: 'Metformina', dose: '850 mg', quote: 'Metformina 850 mg cada 12 h' },
  ] }] };
// a lab report, as intake.test.mjs makes one: the lab reader reads it, so it is not read here
const REPORT = ['LABORATORIO DE ANALISIS CLINICOS', 'Fecha Toma: 15/11/2026 08:10:00AM', 'QUIMICA CLINICA', '+INSULINA EN SUERO 10.50 uU/mL 2.60 - 24.90',
  'COLESTEROL HDL 41.0 mg/dL 40.0 - 60.0', 'COLESTEROL TOTAL 182.0 mg/dL 0.0 - 200.0', 'FERRITINA 80.00 ug/L 30.00 - 400.00'];

function pdf(name, lines) {
  const txt = join(tmp, name + '.txt'), out = join(tmp, name + '.pdf');
  writeFileSync(txt, lines.join('\n\n') + '\n');
  writeFileSync(out, execFileSync('cupsfilter', ['-m', 'application/pdf', txt], { stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 50e6 }));
  return out;
}

let api, intake, dbPath, person, code, readingPath, rxPdf;
// a record folder the server's own environment names (VAULT_RECORD): the helper must never let the pipeline write there
let decoy, decoyBefore;
const snapshot = dir => Object.fromEntries(readdirSync(dir, { recursive: true, withFileTypes: true }).filter(e => e.isFile())
  .map(e => { const p = join(e.parentPath, e.name); return [p, createHash('sha256').update(readFileSync(p)).digest('hex')]; }));

async function start(db, env = {}) {
  const [p, ip] = [await freePort(), await freePort()];
  const proc = spawn(process.execPath, ['src/index.ts'], { cwd: join(ROOT, 'server'), stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, VAULT_RECORD: decoy, VAULT_DB: db, VAULT_PIPELINE: code, VAULT_READER: `fixed:${readingPath}`, PORT: String(p), INTAKE_PORT: String(ip), BITACORA_CACHE: join(tmp, `cache-${p}`), ...env } });
  proc.log = '';
  proc.stdout.on('data', d => { proc.log += d; }); proc.stderr.on('data', d => { proc.log += d; });
  procs.push(proc);
  const urls = { api: `http://127.0.0.1:${p}`, intake: `http://127.0.0.1:${ip}` };
  for (const url of [`${urls.api}/api/labs`, `${urls.intake}/nothing`]) {
    const end = Date.now() + 60_000;
    for (;;) {
      if (proc.exitCode !== null) throw new Error(`the server stopped\n${proc.log}`);
      try { await fetch(url); break; } catch { /* not up yet */ }
      if (Date.now() > end) throw new Error(`${url} did not answer\n${proc.log}`);
      await sleep(250);
    }
  }
  return urls;
}

before(async () => {
  if (skip) return;
  dbPath = execFileSync('python3', ['-I', join(PIPELINE, 'testvault', 'make.py'), join(tmp, 'person')],
    { env: { ...process.env, QUIET: '1', VAULT_RECORD: '', VAULT_DB: '' }, encoding: 'utf8' }).trim().split('\n').pop();
  person = dirname(dbPath); code = join(dirname(person), 'code');
  readingPath = join(tmp, 'reading.json');
  writeFileSync(readingPath, JSON.stringify(READING));
  decoy = join(tmp, 'decoy-record'); cpSync(join(person, 'record'), decoy, { recursive: true }); decoyBefore = snapshot(decoy);
  ({ api, intake } = await start(dbPath));
  rxPdf = pdf('receta', RX);
});

// the uploads this test made and the helper keeps (one waiting for a date, one whose add was refused) go with it
const made = new Set();
after(() => { for (const p of procs) p.kill(); for (const id of made) rmSync(join(UPLOADS, id), { recursive: true, force: true }); rmSync(tmp, { recursive: true, force: true }); });

async function post(path, body, headers = {}, base = intake) {
  const r = await fetch(`${base}${path}`, { method: 'POST', headers: { Origin: ORIGIN, ...headers }, body });
  try { const j = await r.clone().json(); if (typeof j.id === 'string' && /^[0-9a-f-]{36}$/.test(j.id)) made.add(j.id); } catch { /* not JSON */ }
  return r;
}
const upload = async (file, name, { type = 'application/pdf', query = '', base } = {}) =>
  post(`/intake/document/review${query}`, await readFile(file), { 'Content-Type': type, 'X-File-Name': encodeURIComponent(name) }, base);
const asJson = (path, body, base) => post(path, JSON.stringify(body), { 'Content-Type': 'application/json' }, base);
const get = async path => (await fetch(`${api}${path}`, { cache: 'no-store' })).json();
// the API reopens the vault once a rebuilt file has been still for a few seconds
async function until(what, path, ok) {
  const end = Date.now() + 90_000;
  for (;;) {
    const j = await get(path);
    if (ok(j)) return j;
    if (Date.now() > end) assert.fail(`${what} never reached ${path}: ${JSON.stringify(j).slice(0, 500)}`);
    await sleep(1000);
  }
}
const uploadsHolding = name => (existsSync(UPLOADS) ? readdirSync(UPLOADS) : []).filter(d => existsSync(join(UPLOADS, d, name)));

test('only PDFs and photos, only from the app', { skip }, async () => {
  assert.equal((await post('/intake/document/review', 'hello', { 'Content-Type': 'text/plain' })).status, 400);
  assert.equal((await post('/intake/document/review', 'x', { Origin: 'https://example.com' })).status, 403);
  // the content type and the file's first bytes must agree
  assert.equal((await upload(rxPdf, 'foto.png', { type: 'image/png' })).status, 400);
  assert.equal((await post('/intake/document/review', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0]), { 'Content-Type': 'application/pdf' })).status, 400);
  const big21 = Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(21 * 1024 * 1024)]);
  assert.equal((await post('/intake/document/review', big21, { 'Content-Type': 'application/pdf' })).status, 413);
  assert.equal((await post('/intake/document/review?date=15/11/2026', await readFile(rxPdf), { 'Content-Type': 'application/pdf' })).status, 400);
  assert.equal((await post('/intake/document/review?id=00000000-0000-0000-0000-000000000000', undefined)).status, 404);
  assert.equal((await asJson('/intake/document/add', { id: 'nope', doc: {}, choices: [] })).status, 404);
  assert.equal((await asJson('/intake/document/add', { id: 'nope' })).status, 400);
  assert.equal((await asJson('/intake/orders/clear', { test: 'Holter de 24 hrs', date: '15/11/2026' })).status, 400);
  const none = await asJson('/intake/orders/clear', { test: 'Nada', date: DAY });
  assert.equal(none.status, 422, await none.clone().text());
  assert.match((await none.json()).error, /no open order for Nada/);
});

test('a lab report is sent to Labs and not kept', { skip }, async () => {
  const r = await upload(pdf('lab', REPORT), 'quimica-documentos.pdf');
  assert.equal(r.status, 200, await r.clone().text());
  assert.deepEqual(await r.json(), { lab: true, name: 'quimica-documentos.pdf' });
  assert.deepEqual(uploadsHolding('quimica-documentos.pdf'), []);
});

test('a document is reviewed, added, and its order cleared', { skip }, async () => {
  const r = await upload(rxPdf, 'receta.pdf');
  assert.equal(r.status, 200, await r.clone().text());
  const rev = await r.json();
  assert.equal(typeof rev.id, 'string');
  assert.equal(rev.dropped, 1);
  assert.deepEqual(rev.proposals.map(p => [p.kind, p.compare]), [['medication', 'upgrades'], ['procedure', 'upgrades'], ['order', 'new']]);
  // the upload waits for the add in its own folder, with the reading and the review
  assert.deepEqual(readdirSync(join(UPLOADS, rev.id)).sort(), ['reading.json', 'receta.pdf', 'review.json']);
  // reviewing it again as of a date that isn't one fails, and leaves the upload and its review as they were: the add below still works
  const bad = await post(`/intake/document/review?id=${rev.id}&date=2026-13-40`, undefined);
  assert.equal(bad.status, 422, await bad.clone().text());
  assert.match((await bad.json()).error, /YYYY-MM-DD/);
  assert.deepEqual(readdirSync(join(UPLOADS, rev.id)).sort(), ['reading.json', 'receta.pdf', 'review.json']);
  // an edit that makes the surgery disagree with the record (on file as 2009): the add is refused with that line compared again, for the
  // panel to move under To settle, and the upload waits on
  const edited = await asJson('/intake/document/add', { id: rev.id, doc: rev.doc,
    choices: rev.proposals.map(p => ({ n: p.n, take: true, ...(p.kind === 'procedure' ? { fields: { date: '2010-05-01' } } : {}) })) });
  assert.equal(edited.status, 422, await edited.clone().text());
  const refused = await edited.json();
  assert.match(refused.error, /Choose how to settle it/);
  assert.deepEqual(refused.settle.map(p => [p.kind, p.compare, p.fields.date, p.on_file?.date, p.says]),
    [['procedure', 'disagrees', '2010-05-01', '2009', 'Appendectomy: document says 2010-05-01, the record has 2009']]);
  assert.ok(existsSync(join(UPLOADS, rev.id, 'receta.pdf')));
  const add = await asJson('/intake/document/add', { id: rev.id, doc: rev.doc, choices: rev.proposals.map(p => ({ n: p.n, take: true })) });
  assert.equal(add.status, 200, await add.clone().text());
  assert.deepEqual(await add.json(), { added: 3, file: 'receta.pdf' });
  assert.equal(existsSync(join(UPLOADS, rev.id)), false);
  assert.deepEqual(snapshot(decoy), decoyBefore, 'the add wrote to the record VAULT_RECORD names');

  const meds = await until('the dose', '/api/medications', j => j.treatments?.some(t => t.dose));
  const levo = meds.treatments.find(t => t.name === 'Levothyroxine 25 µg');
  assert.deepEqual([levo.dose, levo.howOften], ['25 µg', 'cada 24 h']);
  assert.ok(meds.treatments.every(t => 'dose' in t && 'howOften' in t));
  // Medications › In documents names the medicine and how often as the document gave them (a document added to the record keeps them as
  // name and how_often; a hand extract as drug and frequency)
  assert.deepEqual(meds.documents.filter(d => d.file === 'receta.pdf').map(d => [d.drug, d.dose, d.frequency]), [['Levotiroxina', '25 µg', 'cada 24 h']]);
  const st = await get('/api/studies');
  assert.deepEqual(st.orders.map(o => [o.test, o.state]), [['Holter de 24 hrs', 'open']]);
  assert.deepEqual(st.orders[0], { test: 'Holter de 24 hrs', by: null, date: DAY, file: 'receta.pdf', state: 'open', registeredBy: null, registeredOn: null });
  assert.deepEqual((await get('/api/documents')).settle, []);

  const clear = await asJson('/intake/orders/clear', { test: 'Holter de 24 hrs', date: DAY });
  assert.equal(clear.status, 200, await clear.clone().text());
  assert.deepEqual(await clear.json(), { cleared: 'Holter de 24 hrs' });
  await until('the cleared order', '/api/studies', j => j.orders?.[0]?.state === 'cleared');

  // the same file again, under another name: known, and not added twice
  const again = await (await upload(rxPdf, 'otra.pdf')).json();
  assert.equal(again.known, true);
  assert.equal(again.same_as, 'receta.pdf');
  const dup = await asJson('/intake/document/add', { id: again.id, doc: again.doc, choices: [] });
  assert.equal(dup.status, 422);
  assert.match((await dup.json()).error, /already in the vault/);
  assert.deepEqual(snapshot(decoy), decoyBefore);
});

test('a hand edit that disagrees with a confirmed entry is listed to settle', { skip }, async () => {
  // after the add above: the appendectomy is on file as 2009-03-12 from the document; a hand edit says 2010
  const pf = join(person, 'profile.json');
  const p = JSON.parse(readFileSync(pf, 'utf8'));
  p.surgeries[0].date = '2010';
  writeFileSync(pf, JSON.stringify(p));
  execFileSync('python3', ['-I', join(code, 'loaders', 'build_db.py'), 'record', 'docfacts', 'kept', 'sources', 'fts'],
    { cwd: person, env: { ...process.env, VAULT_HOME: person, VAULT_RECORD: '' }, stdio: 'ignore' });
  const d = await until('the pair to settle', '/api/documents', j => j.settle?.length);
  assert.equal(d.settle.length, 1);
  assert.deepEqual({ ...d.settle[0], topic: typeof d.settle[0].topic }, { kind: 'procedure', topic: 'string', onFile: '2010', document: '2009-03-12', file: 'receta.pdf' });
});

test('a document without a date is kept until one is chosen', { skip }, async () => {
  const lines = ['Receta médica. Dra. Laura Méndez Ortiz, medicina interna.', 'Sulfato ferroso 325 mg cada 24 h.', 'Paciente estable, sin datos de alarma.'];
  writeFileSync(readingPath, JSON.stringify({ available: true, reason: null, chunks: [{ ok: true, doc: { kind: 'prescription', date: null, title: 'Receta médica' },
    proposals: [{ kind: 'medication', name: 'Sulfato ferroso', dose: '325 mg', howOften: 'cada 24 h', quote: 'Sulfato ferroso 325 mg cada 24 h' }] }] }));
  const first = await upload(pdf('sin-fecha', lines), 'sin fecha.pdf');
  assert.equal(first.status, 422, await first.clone().text());
  const j = await first.json();
  assert.equal(j.needs, 'date');
  assert.equal(typeof j.id, 'string');
  assert.deepEqual(readdirSync(join(UPLOADS, j.id)).sort(), ['reading.json', 'sin fecha.pdf']);
  // the same upload, reviewed again with the date chosen; the saved reading is used, so the reader isn't asked again
  writeFileSync(readingPath, JSON.stringify({ available: false, reason: 'not asked again', chunks: [] }));
  // (a failed try first, with a date that isn't one: the upload waits on)
  const wrong = await post(`/intake/document/review?id=${j.id}&date=2026-13-40`, undefined);
  assert.equal(wrong.status, 422, await wrong.clone().text());
  assert.deepEqual(readdirSync(join(UPLOADS, j.id)).sort(), ['reading.json', 'sin fecha.pdf']);
  const second = await post(`/intake/document/review?id=${j.id}&date=${DAY}`, undefined);
  assert.equal(second.status, 200, await second.clone().text());
  const rev = await second.json();
  assert.equal(rev.id, j.id);
  assert.equal(rev.doc.date, DAY);
  assert.deepEqual(rev.proposals.map(p => p.kind), ['medication']);
  assert.ok(existsSync(join(UPLOADS, j.id, 'review.json')));
  // added with nothing taken (it is still filed); while the add runs (its choices are written first), the upload can't be reviewed again
  const adding = asJson('/intake/document/add', { id: j.id, doc: rev.doc, choices: [] });
  for (const end = Date.now() + 10_000; !existsSync(join(UPLOADS, j.id, 'choices.json'));) {
    if (Date.now() > end) assert.fail('the add never wrote its choices');
    await sleep(5);
  }
  const during = await post(`/intake/document/review?id=${j.id}&date=${DAY}`, undefined);
  assert.equal(during.status, 409, await during.clone().text());
  assert.match((await during.json()).error, /being added/);
  // nor can any other document be reviewed while the vault is rebuilt, nor this upload be cancelled
  const other = await upload(rxPdf, 'otra receta.pdf');
  assert.equal(other.status, 409, await other.clone().text());
  assert.equal((await other.json()).error, 'Another report or document is being added. Try again in a moment.');
  assert.deepEqual(uploadsHolding('otra receta.pdf'), []);
  const cancel = await post(`/intake/document/cancel?id=${j.id}`, undefined);
  assert.equal(cancel.status, 409, await cancel.clone().text());
  const added = await adding;
  assert.equal(added.status, 200, await added.clone().text());
  assert.deepEqual(await added.json(), { added: 0, file: 'sin fecha.pdf' });
  assert.equal(existsSync(join(UPLOADS, j.id)), false);
  // the iron it read and was left out is kept with the document only: not on Medications, and no evidence for her iron deficiency (whose
  // terms its line would match)
  await until('the document', '/api/documents', d => d.docs?.some(x => x.file === 'sin fecha.pdf'));
  const meds = await get('/api/medications');
  assert.deepEqual(meds.documents.filter(d => d.file === 'sin fecha.pdf'), []);
  assert.ok(meds.documents.some(d => d.file === 'receta.pdf'));
  const { conditions } = await get('/api/summary');
  const iron = conditions.find(c => c.name === 'Iron deficiency');
  assert.equal(iron.state, 'past');
  assert.deepEqual(iron.documents.filter(d => d.file === 'sin fecha.pdf'), []);
  // a line taken is evidence: receta.pdf (titled "Receta médica") names her hypothyroidism's levothyroxine only in what it added
  const thyroid = conditions.find(c => c.name === 'Subclinical hypothyroidism');
  assert.deepEqual(thyroid.documents.filter(d => d.file === 'receta.pdf').map(d => d.title), ['Receta médica']);
  const doc = await get(`/api/doc?file=${encodeURIComponent('sin fecha.pdf')}`);
  assert.deepEqual(doc.facts.filter(f => f.type === 'medication').map(f => JSON.parse(f.fields).left_out), [true]);
});

test('an unavailable reader leaves nothing behind', { skip }, async () => {
  writeFileSync(readingPath, JSON.stringify({ available: false, reason: 'Apple Intelligence is off', chunks: [] }));
  const r = await upload(rxPdf, 'receta3.pdf');
  assert.equal(r.status, 422);
  assert.match((await r.json()).error, /Apple Intelligence is off/);
  assert.deepEqual(uploadsHolding('receta3.pdf'), []);
});

// a pipeline whose document review takes its time, for stopping one: its first review of a file named lenta… asks for a date at once, and
// any other review writes its process id beside the reading's folder and waits
const SLOW = `import os, sys, json, time, signal
signal.signal(signal.SIGTERM, lambda *a: (print(json.dumps({'error': 'Stopped before the document was read.'})), sys.exit(1)))
name = os.path.basename(sys.argv[1])
if '--date' not in sys.argv and name.startswith('lenta'):
    print(json.dumps({'error': 'The document does not say its date. Choose one.', 'needs': 'date', 'proposals': [], 'kept': [],
                      'doc': {'kind': None, 'date': None, 'issuer': None, 'author': None, 'title': None}})); sys.exit(1)
with open(os.path.join(os.environ['SLOW_MARKS'], name + '.pid'), 'w') as f: f.write(str(os.getpid()))
time.sleep(120)
`;
const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
async function waitFor(what, ok, ms = 30_000) {
  for (const end = Date.now() + ms; !ok();) { if (Date.now() > end) assert.fail(`${what} never happened`); await sleep(50); }
}

test('Cancel drops an upload, and stops a review still running', { skip }, async () => {
  writeFileSync(readingPath, JSON.stringify(READING));
  const r = await upload(rxPdf, 'cancelada.pdf');
  assert.equal(r.status, 200, await r.clone().text());
  const { id } = await r.json();
  assert.ok(existsSync(join(UPLOADS, id)));
  const c = await post(`/intake/document/cancel?id=${id}`, undefined);
  assert.equal(c.status, 200, await c.clone().text());
  assert.deepEqual(await c.json(), { cancelled: id });
  assert.equal(existsSync(join(UPLOADS, id)), false);
  assert.equal((await post(`/intake/document/cancel?id=${id}`, undefined)).status, 200);   // nothing left to drop
  assert.equal((await post('/intake/document/cancel?id=nope', undefined)).status, 400);
  assert.equal((await post(`/intake/document/cancel?id=${id}`, undefined, { Origin: 'https://example.com' })).status, 403);

  const slow = join(tmp, 'slow-code'), marks = join(tmp, 'slow-marks');
  cpSync(code, slow, { recursive: true }); writeFileSync(join(slow, 'loaders', 'read_document.py'), SLOW); mkdirSync(marks);
  const s = await start(dbPath, { VAULT_PIPELINE: slow, SLOW_MARKS: marks });
  const pidOf = name => { try { return Number(readFileSync(join(marks, name + '.pid'), 'utf8')); } catch { return 0; } };
  // an upload reviewed again with its date: Cancel stops that review and drops the upload
  const first = await upload(rxPdf, 'lenta.pdf', { base: s.intake });
  assert.equal(first.status, 422, await first.clone().text());
  const { id: slowId } = await first.json();
  const again = post(`/intake/document/review?id=${slowId}&date=${DAY}`, undefined, {}, s.intake);
  await waitFor('the second review', () => pidOf('lenta.pdf'));
  const stop = await post(`/intake/document/cancel?id=${slowId}`, undefined, {}, s.intake);
  assert.equal(stop.status, 200, await stop.clone().text());
  assert.equal(alive(pidOf('lenta.pdf')), false, 'the review still runs');
  assert.equal(existsSync(join(UPLOADS, slowId)), false);
  assert.match((await (await again).json()).error, /Stopped/);
  // a first reading the app stops waiting for (Cancel while it reads, the page closed): the review stops and its upload goes
  const quit = new AbortController();
  const asked = fetch(`${s.intake}/intake/document/review`, { method: 'POST', signal: quit.signal,
    headers: { Origin: ORIGIN, 'Content-Type': 'application/pdf', 'X-File-Name': 'abandonada.pdf' }, body: await readFile(rxPdf) }).catch(() => null);
  await waitFor('the first review', () => pidOf('abandonada.pdf'));
  assert.equal(uploadsHolding('abandonada.pdf').length, 1);
  quit.abort(); await asked;
  await waitFor('the review to stop and its upload to go', () => !alive(pidOf('abandonada.pdf')) && !uploadsHolding('abandonada.pdf').length);
});

test('a photo goes through the type check and is read from the text recognised in it', { skip }, async () => {
  // a PNG of the prescription, made with sips (through a JPEG, so that the page has no transparent background)
  const jpg = join(tmp, 'receta-foto.jpg'), png = join(tmp, 'receta-foto.png');
  execFileSync('sips', ['-s', 'format', 'jpeg', rxPdf, '--out', jpg], { stdio: 'ignore' });
  execFileSync('sips', ['-s', 'format', 'png', jpg, '--out', png], { stdio: 'ignore' });
  writeFileSync(readingPath, JSON.stringify({ available: true, reason: null, chunks: [{ ok: true, doc: { kind: 'lab report', date: DAY, title: 'Receta médica' },
    proposals: [{ kind: 'order', test: 'Holter de 24 hrs', quote: 'Holter de 24 hrs' }] }] }));
  assert.equal((await upload(png, 'foto.png', { type: 'image/jpeg' })).status, 400);   // its bytes are a PNG's
  const r = await upload(png, 'foto de la receta.png', { type: 'image/png' });
  assert.equal(r.status, 200, await r.clone().text());
  const rev = await r.json();
  assert.deepEqual([rev.name, rev.text_source, rev.pages, rev.dropped], ['foto de la receta.png', 'ocr', 1, 0]);
  assert.deepEqual(rev.proposals.map(p => [p.kind, p.fields.test]), [['order', 'Holter de 24 hrs']]);
  // the reader took it for a lab report: its values go to Labs from the report's PDF, and the review says so
  assert.match(rev.note, /photo of a lab report.*PDF/);
  assert.deepEqual(readdirSync(join(UPLOADS, rev.id)).sort(), ['foto de la receta.png', 'reading.json', 'review.json']);
});

test('no documents for a vault the pipeline does not rebuild', { skip }, async () => {
  const other = join(tmp, 'other', 'mine.sqlite');
  cpSync(dbPath, other);
  if (existsSync(dbPath + '-wal')) cpSync(dbPath + '-wal', other + '-wal');
  const o = await start(other);
  for (const r of [await upload(rxPdf, 'receta.pdf', { base: o.intake }), await asJson('/intake/document/add', { id: '00000000-0000-0000-0000-000000000000', doc: {}, choices: [] }, o.intake),
    await asJson('/intake/orders/clear', { test: 'Holter de 24 hrs', date: DAY }, o.intake)]) {
    assert.equal(r.status, 409);
    assert.match((await r.json()).error, /the pipeline rebuilds health\.sqlite, and this vault is mine\.sqlite/);
  }
});

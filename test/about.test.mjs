// The guided flow, About you, through the intake helper: what a person tells is read (the vault pipeline's tell.py), reviewed, added and
// followed up, the vault is rebuilt in the background, and the API then returns it as "You said". Builds the made-up person from her
// exports only (as a vault built in Vaults is), starts the API server (which starts the helper) on free ports with a fixed reading in
// place of Apple's model, and posts answers to it. Skipped without VAULT_PIPELINE. Nothing is written outside a temporary folder.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync, writeFileSync, readFileSync, renameSync, cpSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { createServer } from 'node:net';

const ROOT = resolve(import.meta.dirname, '..');
const PIPELINE = process.env.VAULT_PIPELINE;
const skip = PIPELINE && existsSync(join(PIPELINE, 'loaders', 'tell.py')) ? false : 'needs VAULT_PIPELINE (with loaders/tell.py)';

const tmp = mkdtempSync(join(tmpdir(), 'bitacora-about-test-'));
const UPLOADS = join(tmpdir(), 'bitacora-intake');
const procs = [];
const freePort = () => new Promise(ok => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const sleep = ms => new Promise(ok => setTimeout(ok, ms));
const ORIGIN = 'http://127.0.0.1:5173';
const ID = /^[0-9a-f-]{36}$/;
const MEDS = 'Tomo metformina 850 dos veces al día desde 2022. Tomé escitalopram 10 casi todo 2025 y lo dejé en febrero.';
const P = (kind, quote, fields) => ({ kind, quote, ...fields });
const MET = { kind: 'medication', key: 'metformin' }, ESC = { kind: 'medication', key: 'escitalopram' };

let api, intake, dbPath, person, code, readingPath;

async function start(db) {
  const [p, ip] = [await freePort(), await freePort()];
  const proc = spawn(process.execPath, ['src/index.ts'], { cwd: join(ROOT, 'server'), stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, VAULT_RECORD: '', VAULT_DB: db, VAULT_PIPELINE: code, VAULT_READER: `fixed:${readingPath}`, PORT: String(p), INTAKE_PORT: String(ip), BITACORA_CACHE: join(tmp, `cache-${p}`) } });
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
  dbPath = execFileSync('python3', ['-I', join(PIPELINE, 'testvault', 'make.py'), join(tmp, 'person'), '--new'],
    { env: { ...process.env, QUIET: '1', VAULT_RECORD: '', VAULT_DB: '' }, encoding: 'utf8' }).trim().split('\n').pop();
  person = dirname(dbPath); code = join(dirname(person), 'code');
  readingPath = join(tmp, 'reading.json');
  writeFileSync(readingPath, '{}');
  ({ api, intake } = await start(dbPath));
});

const made = new Set();   // the answers read here that the helper may still keep
after(() => { for (const p of procs) p.kill(); for (const id of made) rmSync(join(UPLOADS, id), { recursive: true, force: true }); rmSync(tmp, { recursive: true, force: true }); });

const post = (path, body, headers = {}, base = intake) => fetch(`${base}${path}`, { method: 'POST', headers: { Origin: ORIGIN, ...headers }, body });
const about = (path, body = {}, base) => post(`/intake/about/${path}`, JSON.stringify(body), { 'Content-Type': 'application/json' }, base);
const get = async path => (await fetch(`${api}${path}`, { cache: 'no-store' })).json();
const answers = () => JSON.parse(readFileSync(join(person, 'record', 'confirmed.json'), 'utf8')).answers;
// the API reopens the vault once a rebuilt file has been still for a few seconds
async function until(what, path, ok) {
  const end = Date.now() + 90_000;
  for (;;) {
    const j = await get(path);
    if (ok(j)) return j;
    if (Date.now() > end) assert.fail(`${what} never reached ${path}: ${JSON.stringify(j).slice(0, 600)}`);
    await sleep(1000);
  }
}
async function state() {
  const r = await about('state');
  assert.equal(r.status, 200, await r.clone().text());
  return r.json();
}
/** waits for the rebuild queue to go quiet: the state then, the vault caught up with the answers or the rebuild failed */
async function quiet() {
  const end = Date.now() + 60_000;
  for (;;) {
    const s = await state();
    if (!s.rebuilding && (s.built_seq === s.seq || s.rebuild_error)) return s;
    if (Date.now() > end) assert.fail(`the rebuild never finished: seq ${s.seq}, built ${s.built_seq}, ${s.rebuild_error}`);
    await sleep(250);
  }
}
/** reads an answer, the fixed reader giving these proposals for it: the review, with its id */
async function read(section, text, proposals, more = {}) {
  writeFileSync(readingPath, JSON.stringify({ available: true, reason: null, chunks: [{ ok: true, proposals }] }));
  const r = await about('read', { section, text, ...more });
  assert.equal(r.status, 200, await r.clone().text());
  const j = await r.json();
  made.add(j.id);
  return j;
}
const ok = async (r, what) => { assert.equal(r.status, 200, `${what}: ${await r.clone().text()}`); return r.json(); };
/** an answer read and added whole */
async function said(section, text, ...proposals) {
  const review = await read(section, text, proposals);
  return ok(await about('add', { id: review.id, choices: review.proposals.map(p => ({ n: p.n, take: true })) }), `adding ${section}`);
}

test('state, read, add and a follow-up on a new person', { skip }, async () => {
  const s0 = await state();
  assert.deepEqual(s0.sections.map(x => x.id), ['about', 'conditions', 'medicines', 'procedures', 'symptoms', 'effects', 'care_team', 'goals']);
  assert.deepEqual([...new Set(s0.sections.filter(x => x.id !== 'effects').map(x => x.state))], ['not started']);
  assert.equal(s0.device.find(d => d.key === 'birth_date').value, '1988-03-14');
  assert.deepEqual([s0.rebuilding, s0.rebuild_error, s0.seq, s0.built_seq], [false, null, 0, 0]);
  // nothing said yet: Home, Vaults and Profile offer the flow (what her devices hold about her is not something she said)
  assert.equal((await get('/api/overview')).reported, 0);

  const review = await read('medicines', MEDS, [
    P('medication', 'metformina 850 dos veces al día desde 2022', { name: 'metformina', dose: '850', howOften: 'dos veces al día', start: '2022' }),
    P('medication', 'escitalopram 10 casi todo 2025 y lo dejé en febrero', { name: 'escitalopram', dose: '10', start: '2025', stop: '2026-02' }),
    P('medication', 'losartán 50 mg', { name: 'losartán', dose: '50 mg' })]);   // not in what she wrote
  assert.match(review.id, ID);
  assert.deepEqual(review.proposals.map(p => [p.fields.name, p.fields.start, p.compare]), [['Metformin', '2022-01-01', 'new'], ['Escitalopram', '2025-01-01', 'new']]);
  assert.equal(review.dropped, 1);
  // her words are kept beside the reading and the review until she adds or cancels; nothing is in the record yet
  for (const f of ['answer.txt', 'reading.json', 'review.json']) assert.ok(existsSync(join(UPLOADS, review.id, f)), f);
  assert.equal(readFileSync(join(UPLOADS, review.id, 'answer.txt'), 'utf8'), MEDS);
  assert.ok(!existsSync(join(person, 'record', 'confirmed.json')));

  assert.deepEqual(await ok(await about('add', { id: review.id, choices: review.proposals.map(p => ({ n: p.n, take: true })) }), 'the add'), { added: 2, seq: 1 });
  assert.ok(!existsSync(join(UPLOADS, review.id)));
  assert.deepEqual(await ok(await about('fill', { entry: MET, field: 'still', value: 'yes' }), 'still'), { filled: 'still', seq: 2 });
  assert.deepEqual(await ok(await about('close', { entry: MET, field: 'by', how: 'unknown' }), 'by'), { closed: 'by', seq: 3 });
  // a date that can't be read is asked again, and nothing is written for it
  assert.deepEqual(await ok(await about('fill', { entry: ESC, field: 'still', value: 'no' }), 'still'), { filled: 'still', seq: 4 });
  const bad = await about('fill', { entry: ESC, field: 'stop', value: 'cuando me casé' });
  assert.deepEqual([bad.status, (await bad.json()).needs], [422, 'date']);

  const s = await quiet();
  assert.deepEqual([s.seq, s.built_seq, s.rebuild_error], [4, 4, null]);
  const med = s.sections.find(x => x.id === 'medicines');
  assert.deepEqual([med.state, med.next.entry.key, med.next.field, med.entries[0].unknown], ['partly', 'escitalopram', 'how_often', ['by']]);
  assert.deepEqual(med.answers.map(a => [a.seq, a.text, a.added]), [[1, MEDS, 2]]);   // her own words stay listed in the section
  const m = await until('the course she told of', '/api/medications', j => j.treatments.some(t => t.name === 'Metformin 850'));
  const course = m.treatments.find(t => t.name === 'Metformin 850');
  assert.deepEqual([course.basis, course.dose, course.howOften, course.start, course.startApprox], ['reported', '850', 'dos veces al día', '2022-01-01', true]);
  assert.ok((await get('/api/summary')).current.some(c => c.name === 'Metformin 850' && c.basis === 'reported'));
});

test('the ways in', { skip }, async () => {
  // once she has said something, Home stops offering the flow: the two medicines she told of are what counts
  const o = await until('what she said', '/api/overview', j => j.reported > 0);
  assert.equal(o.reported, 2);
});

test('only from the app, and only what can be read or found', { skip }, async () => {
  assert.equal((await post('/intake/about/state', '{}', { Origin: 'https://example.com' })).status, 403);
  assert.equal((await about('read', { section: 'medicines' })).status, 400);
  assert.equal((await about('read', { section: 'medicines', text: '   ' })).status, 400);
  writeFileSync(readingPath, JSON.stringify({ available: true, reason: null, chunks: [{ ok: true, proposals: [] }] }));
  const nowhere = await about('read', { section: 'horoscope', text: 'x' });
  assert.deepEqual([nowhere.status, /not a section/.test((await nowhere.json()).error)], [422, true]);
  assert.equal((await about('add', { id: '00000000-0000-0000-0000-000000000000', choices: [] })).status, 404);
  assert.equal((await about('add', { id: 'nope' })).status, 400);
  assert.equal((await about('fill', { entry: { kind: 'medication' }, field: 'dose', value: '1' })).status, 400);
  assert.equal((await about('close', { entry: MET, field: 'dose', how: 'never' })).status, 400);
  assert.equal((await about('done', {})).status, 400);
  assert.equal((await about('correct', { entry: MET })).status, 400);
  const closed = await about('fill', { entry: MET, field: 'still', value: 'no' });   // answered already
  assert.deepEqual([closed.status, (await closed.json()).error], [422, "That question isn't open any more."]);
  // a review she doesn't add is dropped when she cancels
  const review = await read('conditions', 'Tengo asma', [P('condition', 'Tengo asma', { name: 'asma' })]);
  assert.equal((await post(`/intake/about/cancel?id=${review.id}`)).status, 200);
  assert.ok(!existsSync(join(UPLOADS, review.id)));
  assert.equal((await about('add', { id: review.id, choices: [] })).status, 404);
});

test('two adds at once keep both answers', { skip }, async () => {
  const before = answers().length;
  const a = await read('conditions', 'Tengo asma desde niña', [P('condition', 'Tengo asma desde niña', { name: 'asma' })]);
  const b = await read('procedures', 'Me hicieron una apendicectomía en 2009', [P('procedure', 'apendicectomía en 2009', { name: 'apendicectomía', date: '2009' })]);
  const all = c => ({ id: c.id, choices: c.proposals.map(p => ({ n: p.n, take: true })) });
  const [ra, rb] = await Promise.all([about('add', all(a)), about('add', all(b))]);
  const [ja, jb] = [await ok(ra, 'the first'), await ok(rb, 'the second')];
  assert.deepEqual([ja.added, jb.added, ja.seq !== jb.seq], [1, 1, true]);
  assert.deepEqual(answers().slice(before).map(e => e.section).sort(), ['conditions', 'procedures']);
  assert.equal(new Set(answers().map(e => e.seq)).size, answers().length);
  // the same review added twice at once (a double click): once, and the other is told it is gone
  const c = await read('care_team', 'Me atiende la doctora Ana Ruiz', [P('careTeam', 'la doctora Ana Ruiz', { name: 'Ana Ruiz', role: 'doctora' })]);
  const twice = await Promise.all([about('add', all(c)), about('add', all(c))]);
  assert.deepEqual(twice.map(r => r.status).sort(), [200, 404]);
  assert.equal(answers().filter(e => e.section === 'care_team').length, 1);
  await quiet();
});

test('a correction and a withdraw reach the screens after the rebuild', { skip }, async () => {
  assert.equal((await ok(await about('correct', { entry: MET, fields: { dose: '1000 mg' } }), 'the correction')).corrected, 'metformin');
  assert.equal((await ok(await about('correct', { entry: ESC, withdraw: true }), 'the withdraw')).corrected, 'escitalopram');
  const s = await quiet();
  assert.deepEqual(s.sections.find(x => x.id === 'medicines').entries.map(e => e.says), ['Metformin 1000 mg, dos veces al día, since about 2022']);
  const m = await until('the corrected course', '/api/medications', j => j.treatments.some(t => t.name === 'Metformin 1000 mg'));
  assert.deepEqual(m.treatments.map(t => [t.name, t.dose]), [['Metformin 1000 mg', '1000 mg']]);
});

test('Profile, Visit prep and Timeline show what was said', { skip }, async () => {
  await said('conditions', 'Tengo hipotiroidismo desde 2021', P('condition', 'hipotiroidismo desde 2021', { name: 'hipotiroidismo', since: '2021' }));
  await said('symptoms', 'Duermo mal: me despierto a las 3', P('symptom', 'me despierto a las 3', { area: 'sueño', item: 'me despierto a las 3' }));
  await said('goals', 'Quiero dormir mejor. ¿Debo hacerme una polisomnografía?',
    P('goal', 'Quiero dormir mejor', { text: 'Quiero dormir mejor' }), P('question', '¿Debo hacerme una polisomnografía?', { text: '¿Debo hacerme una polisomnografía?' }));
  // what the medicine did, a row for each symptom area: the grid's answer goes as an object
  const fx = (await state()).sections.find(x => x.id === 'effects').next;
  assert.deepEqual([fx.type, fx.rows, fx.entry.key], ['grid', ['Sueño'], 'metformin']);
  assert.equal((await ok(await about('fill', { entry: MET, field: 'effect', value: { Sueño: 'better', note: 'duermo de corrido' } }), 'the grid')).added, 1);
  assert.equal((await ok(await about('done', { section: 'goals' }), 'done')).done, 'goals');
  const s = await quiet();
  assert.deepEqual(['effects', 'goals'].map(id => s.sections.find(x => x.id === id).state), ['done', 'done']);

  const visit = await until('her symptoms', '/api/visit', j => j.symptoms.some(g => g.area === 'Sueño'));
  assert.deepEqual(visit.symptoms.find(g => g.area === 'Sueño').items, ['me despierto a las 3']);
  assert.deepEqual([visit.lists.goal, visit.lists.question], [['Quiero dormir mejor'], ['¿Debo hacerme una polisomnografía?']]);
  const facts = (await get('/api/profile')).facts;
  assert.equal(facts.find(f => f.key === 'birth_date').basis, 'device');
  assert.equal(facts.find(f => f.key === 'blood_type').value, 'A+');
  const sum = await get('/api/summary');
  assert.deepEqual(sum.conditions.map(c => [c.name, c.basis, c.since]).sort(), [['Asma', 'reported', null], ['Hipotiroidismo', 'reported', '2021']]);
  const line = (await get('/api/timeline')).filter(i => i.reported && ['2021', '2009'].includes(i.date)).map(i => [i.date, i.kind, i.title]).sort();
  assert.equal(line.length, 2, JSON.stringify(line));
  assert.deepEqual(line[1], ['2021', 'diagnosis', 'Diagnosed: Hipotiroidismo']);
  assert.deepEqual([line[0][0], line[0][1]], ['2009', 'procedure']);
  const med = await get('/api/medications');
  assert.deepEqual([med.effects.areas, med.effects.rows.map(r => [r.treatment, r.cells['Sueño']])], [['Sueño'], [['Metformin 1000 mg', { effect: 'better', note: 'duermo de corrido' }]]]);
});

test('a failed rebuild is reported and the next add retries', { skip }, async () => {
  const core = join(person, 'pipeline', 'core_built.json');   // what the record stage reads first: without it the build stops
  renameSync(core, core + '.away');
  let failed;
  try {
    assert.equal((await ok(await about('done', { section: 'conditions' }), 'done')).done, 'conditions');   // the answer is kept whatever the rebuild does
    failed = await quiet();
  } finally { renameSync(core + '.away', core); }
  assert.equal(typeof failed.rebuild_error, 'string');
  assert.ok(failed.built_seq < failed.seq && /build_db\.py failed/.test(failed.rebuild_error), failed.rebuild_error);
  assert.equal(failed.sections.find(x => x.id === 'conditions').state, 'done');
  assert.equal((await ok(await about('done', { section: 'procedures' }), 'done')).done, 'procedures');
  const s = await quiet();
  assert.deepEqual([s.rebuild_error, s.built_seq], [null, s.seq]);
  await until('her record again', '/api/summary', j => j.conditions.length === 2);
});

test('a medicine still taken, with a start nobody knows, is taken now on every screen', { skip }, async () => {
  // the final review, I2
  await said('medicines', 'Tomo losartán 50 mg', P('medication', 'losartán 50 mg', { name: 'losartán', dose: '50 mg' }));
  const LOS = { kind: 'medication', key: 'losartan' };
  await ok(await about('fill', { entry: LOS, field: 'still', value: 'yes' }), 'still');
  await ok(await about('close', { entry: LOS, field: 'start', how: 'unknown' }), 'start');
  await quiet();
  const sum = await until('the course with no start', '/api/summary', j => j.current.some(c => c.name === 'Losartan 50 mg'));
  assert.deepEqual(sum.current.find(c => c.name === 'Losartan 50 mg'), { name: 'Losartan 50 mg', group: 'Cardiometabolic', since: null, approx: false, basis: 'reported' });
  const rx = (await get('/api/medications')).treatments.find(t => t.name === 'Losartan 50 mg');
  assert.deepEqual([rx.kind, rx.start, rx.startUnknown, rx.current], ['span', null, true, true]);
  assert.ok((await get('/api/visit')).current.some(c => c.name === 'Losartan 50 mg' && c.since === null));
});

test('an answer the vault never caught up with is built when the state is asked for', { skip }, async () => {
  // final review, I1: the helper stopped before its rebuild (here the answer is written behind its back): nothing else would ever start one
  const out = JSON.parse(execFileSync('python3', ['-I', join(code, 'loaders', 'tell.py'), '--done', '--section', 'care_team', '--json'],
    { env: { ...process.env, VAULT_HOME: person, VAULT_RECORD: '', VAULT_DB: '' }, encoding: 'utf8' }));
  const s = await quiet();
  assert.deepEqual([s.seq, s.built_seq, s.rebuild_error], [out.seq, out.seq, null]);
});

test('a review can be added long after it was read', { skip }, async () => {
  // final review, I6: a long text takes long to read and to go through: its review is not swept away after half an hour
  const review = await read('symptoms', 'Me duele la espalda', [P('symptom', 'Me duele la espalda', { area: 'espalda', item: 'Me duele la espalda' })]);
  const old = new Date(Date.now() - 2 * 60 * 60 * 1000);
  utimesSync(join(UPLOADS, review.id), old, old);
  assert.equal((await ok(await about('add', { id: review.id, choices: [{ n: 0, take: true }] }), 'the late add')).added, 1);
  await quiet();
});

test('no about routes for a vault the pipeline does not rebuild', { skip }, async () => {
  const other = join(tmp, 'other.sqlite');
  cpSync(dbPath, other);
  const u = await start(other);
  for (const path of ['state', 'read', 'add', 'fill', 'close', 'done', 'correct']) {
    const r = await about(path, { section: 'medicines', text: 'x' }, u.intake);
    assert.equal(r.status, 409, path);
    assert.match((await r.json()).error, /other\.sqlite/);
  }
});

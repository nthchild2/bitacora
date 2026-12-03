// The intake helper: takes a lab report PDF and hands it to the vault pipeline's command (add_lab_report.py), reads any other medical
// document (a PDF or a photo) into the record with read_document.py and clears an order it left open, builds a new vault from a
// person's exports (exports.ts), takes what the person tells in the guided flow, About you (tell.py), and switches which vault the app
// shows (vaults.ts).
// It is separate from the API server, which stays read-only. It binds to 127.0.0.1 and answers only the app's own pages.
import { createServer, type IncomingMessage, type ServerResponse, type Server } from 'node:http';
import { execFile, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { addFile, build, removeFile, status, sweepBatches } from './exports.ts';
import type { Vaults } from './vaults.ts';
import { mkdir, writeFile, readdir, rm, stat, access, utimes } from 'node:fs/promises';

const MAX_BYTES = 20 * 1024 * 1024;
const KEEP_MS = 30 * 60 * 1000;
const ANSWER_KEEP_MS = 24 * 60 * 60 * 1000; // an answer read in About you: a long text takes long to read and to go through
const UPLOADS = join(tmpdir(), 'bitacora-intake');
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[0-9a-f-]{36}$/;
const LAB_SCRIPT = 'loaders/add_lab_report.py', DOC_SCRIPT = 'loaders/read_document.py', TELL_SCRIPT = 'loaders/tell.py';
const BUSY = 'Another report or document is being added. Try again in a moment.';
const UPDATING = 'The vault is being updated with what you told us. Try again in a moment.';
const ANSWER_GONE = 'That answer is unknown or has expired. Read it again.';
const SECTION = /^[a-z_]{1,24}$/;
// a pasted text is read once for each section, about three minutes for every 2,300 characters: 60,000 characters take over an hour
const PASTE_MS = 3 * 60 * 60 * 1000;
const REVIEWING = 'This document is still being reviewed. Try again in a moment.';
const GONE = 'That upload is unknown or has expired. Choose the file again.';
// what a document may be: the content type the browser sends, the file's first bytes, and the names it may keep (the first when its own isn't one)
const KINDS = [
  { type: 'application/pdf', exts: ['.pdf'], is: (b: Buffer) => b.subarray(0, 5).toString('latin1') === '%PDF-' },
  { type: 'image/jpeg', exts: ['.jpg', '.jpeg'], is: (b: Buffer) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { type: 'image/png', exts: ['.png'], is: (b: Buffer) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 },
  { type: 'image/heic', exts: ['.heic'], is: (b: Buffer) => ['ftypheic', 'ftypheix', 'ftypmif1'].includes(b.subarray(4, 12).toString('latin1')) },
];
const KEPT_EXT = /\.(pdf|jpe?g|png|heic)$/i; // the upload in a document's folder, beside reading.json, review.json and choices.json

type Result = { status: number; body: Record<string, unknown>; stdout: string };
type Pipeline = { pipeline: string; vaultDir: string }; // the pipeline's folder, and the folder of the vault it rebuilds

let adding = false; // one add at a time (a lab report, a document or an order cleared): each rebuilds part of the vault
// What the person tells in the guided flow is written to the record at once (one write at a time, so that two at once both land) and
// the vault is rebuilt behind it: one rebuild at a time, each catching up with everything told so far. The flow never waits for it
let writing: Promise<unknown> = Promise.resolve();
// Each vault has its own rebuild: whether one is running, whether another was asked for meanwhile (or while something was being
// added), why the last one failed, and a promise that settles when the one running ends
type Rebuild = { t: Pipeline; running: boolean; again: boolean; error: string | null; done: Promise<void> };
const rebuilds = new Map<string, Rebuild>();
function rebuildOf(t: Pipeline): Rebuild {
  let r = rebuilds.get(t.vaultDir);
  if (!r) rebuilds.set(t.vaultDir, (r = { t, running: false, again: false, error: null, done: Promise.resolve() }));
  return r;
}
// the document upload being added, and those being reviewed: a review and an add of the same upload never run together (either could
// remove the folder under the other), and the sweep leaves them alone
let addingId: string | null = null;
const reviewing = new Set<string>();
// the review running for each upload being reviewed, so that a cancel (or the app going away) can stop it
const reviews = new Map<string, ChildProcess>();

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

// the chosen file's name reduced to a harmless basename, since the kept file is named after it: letters of any language, digits, spaces
// and . _ - ( ) stay (so "Química (1).pdf" is kept as the pipeline's own command would keep it), anything else becomes _, and the name
// before its extension is cut to 150 bytes. The extension is kept when it is one of exts (a lab report's .pdf, or those of the kind of
// file a document is), else the first of them is added, so the pipeline reads the file as what it is
function safeName(raw: string | undefined, exts: readonly string[] = ['.pdf'], fallback = 'report'): string {
  let n = raw ?? '';
  try { n = decodeURIComponent(n); } catch { /* keep it as sent */ }
  n = (n.split(/[\\/]/).pop() ?? '').normalize('NFC').replace(/[^\p{L}\p{M}\p{N}._ ()-]/gu, '_').replace(/^\.+/, '').trim();
  const dot = n.lastIndexOf('.');
  const ext = dot > 0 && exts.includes(n.slice(dot).toLowerCase()) ? n.slice(dot) : null;
  const stem = ext ? n.slice(0, dot) : n;
  let base = '';
  for (const ch of stem) { if (Buffer.byteLength(base + ch) > 150) break; base += ch; }
  base = base.trim();
  return base ? `${base}${ext ?? exts[0]}` : `${fallback}${exts[0]}`;
}

// reads the body, counting bytes; past the limit it keeps draining (so the client can read the answer) but keeps nothing
function readBody(req: IncomingMessage): Promise<Buffer | null> {
  return new Promise((ok, fail) => {
    const parts: Buffer[] = [];
    let n = 0, over = false;
    req.on('data', (c: Buffer) => { n += c.length; if (n > MAX_BYTES) { over = true; parts.length = 0; } else if (!over) parts.push(c); });
    req.on('end', () => ok(over ? null : Buffer.concat(parts)));
    req.on('error', fail);
  });
}

// drops lab reports and documents nobody added within 30 minutes (export batches keep longer: see exports.ts)
async function sweep() {
  await sweepBatches(UPLOADS);
  try {
    for (const d of await readdir(UPLOADS)) {
      if (!ID.test(d) || d === addingId || reviewing.has(d)) continue;
      const p = join(UPLOADS, d);
      const keep = (await exists(join(p, 'answer.txt'))) ? ANSWER_KEEP_MS : KEEP_MS;
      if (Date.now() - (await stat(p)).mtimeMs > keep) await rm(p, { recursive: true, force: true });
    }
  } catch { /* nothing uploaded yet */ }
}

// runs one of the pipeline's commands (script is its path in the pipeline) with --json, on the file when there is one. The 10 minutes
// cover a document read by Apple's model; past them the command is stopped (SIGTERM), undoes what it began and answers why. started is
// given the child as it starts
function run(o: Pipeline, script: string, file: string | null, args: string[], started?: (child: ChildProcess) => void, timeout = 10 * 60 * 1000): Promise<Result> {
  return new Promise(ok => {
    // the pipeline finds the person's record through VAULT_HOME; a VAULT_RECORD left in this server's environment would send the add
    // into another person's record and originals, so it is cleared. VAULT_READER (which reader reads a document) passes through
    const child = execFile('python3', ['-I', join(o.pipeline, script), ...(file ? [file] : []), '--json', ...args],
      { env: { ...process.env, VAULT_HOME: o.vaultDir, VAULT_RECORD: '', VAULT_LOADING: '' }, timeout, maxBuffer: 10 * 1024 * 1024 },
      (err, stdout, stderr) => {
        let json: Record<string, unknown> | null = null;
        try { const j = JSON.parse(stdout); if (j && typeof j === 'object' && !Array.isArray(j)) json = j; } catch { /* a crash leaves stdout empty */ }
        if (json && !err) return ok({ status: 200, body: json, stdout });
        if (json && typeof json.error === 'string') return ok({ status: 422, body: json, stdout });
        const tail = String(stderr || err?.message || '').trim().split('\n').slice(-3).join('\n');
        ok({ status: 500, body: { error: tail || `The ${script === LAB_SCRIPT ? 'lab report' : script === TELL_SCRIPT ? 'About you' : 'document'} command failed.` }, stdout });
      });
    started?.(child);
  });
}

// stops a review's command (SIGTERM: it removes its own temporary files and answers why) and waits for it to end
function stop(child: ChildProcess): Promise<void> {
  return new Promise(done => {
    if (child.exitCode !== null || child.signalCode !== null) return done();
    child.once('close', () => done());
    child.kill('SIGTERM');
  });
}

async function review(o: Pipeline, req: IncomingMessage, res: ServerResponse, url: URL) {
  const date = url.searchParams.get('date');
  if (date !== null && !DATE.test(date)) return send(res, 400, { error: 'The date must be YYYY-MM-DD.' });
  const body = await readBody(req);
  if (!body) return send(res, 413, { error: 'The file is over 20 MB.' });
  if (!/^application\/pdf\b/i.test(req.headers['content-type'] ?? '') || body.subarray(0, 5).toString('latin1') !== '%PDF-')
    return send(res, 400, { error: 'That is not a PDF.' });
  const id = randomUUID();
  const dir = join(UPLOADS, id);
  const file = join(dir, safeName(req.headers['x-file-name'] as string | undefined));
  await mkdir(dir, { recursive: true });
  await writeFile(file, body);
  const r = await run(o, LAB_SCRIPT, file, date ? ['--date', date] : []);
  // a rejected file is not kept; a read one waits for the add
  if (r.status !== 200) await rm(dir, { recursive: true, force: true });
  send(res, r.status, r.status === 200 ? { id, ...r.body } : r.body);
}

async function addReport(o: Pipeline, req: IncomingMessage, res: ServerResponse) {
  const raw = await readBody(req);
  let q: { id?: unknown; date?: unknown } = {};
  try { q = JSON.parse(raw?.toString('utf8') ?? ''); } catch { /* checked below */ }
  if (typeof q.id !== 'string' || typeof q.date !== 'string' || !DATE.test(q.date)) return send(res, 400, { error: 'Send { id, date }.' });
  const dir = ID.test(q.id) ? join(UPLOADS, q.id) : null;
  const name = dir ? (await readdir(dir).catch(() => []))[0] : undefined;
  if (!dir || !name) return send(res, 404, { error: 'That upload is unknown or has expired. Choose the file again.' });
  if (adding) return send(res, 409, { error: BUSY });
  if (rebuildOf(o).running) return send(res, 409, { error: UPDATING });
  adding = true;
  try {
    await writing;
    const r = await run(o, LAB_SCRIPT, join(dir, name), ['--date', q.date, '--add']);
    if (r.status === 200) await rm(dir, { recursive: true, force: true });
    send(res, r.status, r.body);
  } finally { added(); }
}

const exists = (path: string) => access(path).then(() => true, () => false);
// an upload in use is new again for the sweep: overwriting a file in its folder doesn't move the folder's time
const touch = (dir: string) => { const now = new Date(); return utimes(dir, now, now).catch(() => { /* gone: the caller finds out */ }); };
const missing = (e: unknown) => (e as NodeJS.ErrnoException)?.code === 'ENOENT';

// a document's upload: its folder in UPLOADS, and the file kept there under its own name, beside the reading saved for it (so a second
// review doesn't ask the model again), the review's answer and the choices made on it
async function upload(id: string): Promise<{ dir: string; file: string } | null> {
  if (!ID.test(id)) return null;
  const dir = join(UPLOADS, id);
  const name = (await readdir(dir).catch(() => [] as string[])).find(n => KEPT_EXT.test(n));
  return name ? { dir, file: join(dir, name) } : null;
}

// reviews a document: a new one sent as the body, or with ?id= and no body the one sent before, again (as when a date is chosen for a
// document that gives none). Nothing is written to the vault
async function reviewDocument(o: Pipeline, req: IncomingMessage, res: ServerResponse, url: URL) {
  const date = url.searchParams.get('date'), again = url.searchParams.get('id');
  if (date !== null && !DATE.test(date)) { req.resume(); return send(res, 400, { error: 'The date must be YYYY-MM-DD.' }); }
  const body = await readBody(req);
  if (!body) return send(res, 413, { error: 'The file is over 20 MB.' });
  // the vault is being rebuilt while anything is added: a comparison with it now could find it half built
  if (adding) return send(res, 409, { error: BUSY });
  if (rebuildOf(o).running) return send(res, 409, { error: UPDATING });
  let id: string, dir: string, file: string;
  if (again !== null) {
    if (body.length) return send(res, 400, { error: 'Send a file, or the id of one sent before, not both.' });
    const u = await upload(again);
    if (!u) return send(res, 404, { error: GONE });
    if (again === addingId) return send(res, 409, { error: BUSY });
    if (reviewing.has(again)) return send(res, 409, { error: REVIEWING });
    ({ dir, file } = u); id = again;
    reviewing.add(id);
    await touch(dir);
  } else {
    const type = (req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
    const kind = KINDS.find(k => k.type === type);
    if (!kind || !kind.is(body)) return send(res, 400, { error: 'That is not a PDF or a photo (JPEG, PNG or HEIC).' });
    id = randomUUID(); dir = join(UPLOADS, id);
    file = join(dir, safeName(req.headers['x-file-name'] as string | undefined, kind.exts, 'document'));
    await mkdir(dir, { recursive: true });
    await writeFile(file, body);
    reviewing.add(id);
  }
  // the app going away before the answer (Cancel during the first reading, the page closed) stops the review: a new upload then leaves
  // nothing behind (an upload reviewed again stays, for the app to cancel by its id)
  let child: ChildProcess | null = null;
  const gone = () => { if (!res.writableEnded && child) void stop(child); };
  res.on('close', gone);
  try {
    const r = await run(o, DOC_SCRIPT, file, ['--review', '--reading', join(dir, 'reading.json'), ...(date ? ['--date', date] : [])],
      c => { child = c; reviews.set(id, c); });
    const answer = join(dir, 'review.json');
    // a lab report goes to Labs, which takes the file again: nothing is kept here
    if (r.status === 200 && r.body.lab === true) { await rm(dir, { recursive: true, force: true }); return send(res, 200, r.body); }
    if (r.status === 200) {
      try { await writeFile(answer, r.stdout); } catch (e) { if (missing(e)) return send(res, 404, { error: GONE }); throw e; }
      return send(res, 200, { id, ...r.body });
    }
    // a document that gives no date waits for one, with what was read (and no review to add from)
    if (r.body.needs === 'date') {
      await rm(answer, { force: true });
      return (await exists(dir)) ? send(res, r.status, { id, ...r.body }) : send(res, 404, { error: GONE });
    }
    // any other failure: a new file leaves nothing behind; an upload reviewed again stays as it was, with its last review, so the person
    // can go on from there (the app keeps that review on screen)
    if (again === null) await rm(dir, { recursive: true, force: true });
    send(res, r.status, r.body);
  } finally { reviewing.delete(id); reviews.delete(id); res.off('close', gone); }
}

// drops a document upload, or an answer read in About you, that nobody will add (the app's Cancel, or the panel closed): a review
// running for it is stopped first, then its folder goes. An upload being added is refused; one unknown or gone already leaves nothing to do
async function cancelDocument(req: IncomingMessage, res: ServerResponse, url: URL) {
  req.resume();
  const id = url.searchParams.get('id') ?? '';
  if (!ID.test(id)) return send(res, 400, { error: 'Send ?id= of an upload.' });
  if (id === addingId) return send(res, 409, { error: BUSY });
  const child = reviews.get(id);
  if (child) await stop(child);
  await rm(join(UPLOADS, id), { recursive: true, force: true });
  send(res, 200, { cancelled: id });
}

// adds a reviewed document with the person's choices ({ doc, choices }, as the pipeline takes them); the vault is rebuilt
async function addDocument(o: Pipeline, req: IncomingMessage, res: ServerResponse) {
  const q = await json(req);
  if (typeof q.id !== 'string' || !q.doc || typeof q.doc !== 'object' || Array.isArray(q.doc) || !Array.isArray(q.choices))
    return send(res, 400, { error: 'Send { id, doc, choices }.' });
  const u = await upload(q.id);
  if (!u) return send(res, 404, { error: GONE });
  const answer = join(u.dir, 'review.json'), choices = join(u.dir, 'choices.json');
  if (!(await exists(answer))) return send(res, 422, { error: "The document hasn't been reviewed with its date yet. Choose its date first." });
  if (adding) return send(res, 409, { error: BUSY });
  if (rebuildOf(o).running) return send(res, 409, { error: UPDATING });
  if (reviewing.has(q.id)) return send(res, 409, { error: REVIEWING });
  adding = true; addingId = q.id;
  try {
    await writing;
    await touch(u.dir);
    await writeFile(choices, JSON.stringify({ doc: q.doc, choices: q.choices }));
    const r = await run(o, DOC_SCRIPT, u.file, ['--add', '--review', answer, '--choices', choices]);
    // an added document is in the vault now; a refused one stays, so the choices can be changed and the add tried again
    if (r.status === 200) await rm(u.dir, { recursive: true, force: true });
    send(res, r.status, r.body);
  } finally { added(); }
}

// marks an open order (ordered, not registered) as no longer waiting for a result; the vault is rebuilt
async function clearOrder(o: Pipeline, req: IncomingMessage, res: ServerResponse) {
  const q = await json(req);
  if (typeof q.test !== 'string' || !q.test.trim() || typeof q.date !== 'string' || !DATE.test(q.date)) return send(res, 400, { error: 'Send { test, date }.' });
  if (adding) return send(res, 409, { error: BUSY });
  if (rebuildOf(o).running) return send(res, 409, { error: UPDATING });
  adding = true;
  try {
    await writing;
    const r = await run(o, DOC_SCRIPT, null, ['--clear-order', q.test, '--date', q.date]);
    send(res, r.status, r.body);
  } finally { added(); }
}

// ---------------------------------------------------------------- the guided flow, About you (the pipeline's tell.py)
// Rebuilds the vault from the record in the background. While a rebuild runs, or a report or document is being added (which rebuilds
// the record itself), the request is kept and one more rebuild runs when that ends. A failure is kept until a rebuild works: the
// answers stay in the record whatever happens to the vault, and the next answer tries again
function queueRebuild(t: Pipeline) {
  const b = rebuildOf(t);
  if (b.running || adding) { b.again = true; return; }
  b.running = true;
  b.done = run(t, TELL_SCRIPT, null, ['--rebuild'])
    .then(r => { b.error = r.status === 200 ? null : String(r.body.error ?? 'The vault could not be rebuilt.'); }, e => { b.error = String(e?.message ?? e); })
    .finally(() => { b.running = false; if (b.again) { b.again = false; queueRebuild(t); } });
}

// the end of an add of a report or a document, or of an order cleared: a rebuild the flow asked for meanwhile runs now
function added() {
  adding = false; addingId = null;
  for (const b of rebuilds.values()) if (b.again && !b.running) { b.again = false; queueRebuild(b.t); }
}

type Entry = { kind: string; key: string; name?: string };
const isEntry = (e: unknown): e is Entry => !!e && typeof e === 'object' && typeof (e as Entry).kind === 'string' && typeof (e as Entry).key === 'string';

async function aboutState(t: Pipeline, req: IncomingMessage, res: ServerResponse) {
  req.resume();
  const r = await run(t, TELL_SCRIPT, null, ['--state']);
  // answers the vault never caught up with (the helper was stopped before or during their rebuild) are built now: only a write starts a
  // rebuild otherwise, and the screens would stay behind until the next answer. Not after a failure, which the next answer tries again
  const b = rebuildOf(t);
  if (r.status === 200 && !b.running && !adding && b.error === null && Number(r.body.seq) > Number(r.body.built_seq)) queueRebuild(t);
  send(res, r.status, r.status === 200 ? { ...r.body, rebuilding: b.running, rebuild_error: b.error } : r.body);
}

// reads an answer ({ section, text }, with the question and the entry asked about for a follow-up that is read) into proposals to
// review. The words are kept in a folder of their own, beside the reading and the review, until they are added or cancelled; nothing
// is written to the record
async function aboutRead(t: Pipeline, req: IncomingMessage, res: ServerResponse) {
  const q = await json(req);
  if (typeof q.section !== 'string' || !SECTION.test(q.section) || typeof q.text !== 'string' || !q.text.trim()
    || (q.question !== undefined && typeof q.question !== 'string') || (q.entry !== undefined && !isEntry(q.entry)))
    return send(res, 400, { error: 'Send { section, text }.' });
  if (adding) return send(res, 409, { error: BUSY });
  // an answer is compared with what the vault holds from documents and devices, and a rebuild empties those tables first: the read
  // starts once the rebuild running now has ended (a few seconds, inside the time a read takes anyway)
  for (const b = rebuildOf(t); b.running;) await b.done;
  if (res.destroyed) return;   // the page left meanwhile
  if (adding) return send(res, 409, { error: BUSY });
  const id = randomUUID(), dir = join(UPLOADS, id), file = join(dir, 'answer.txt');
  await mkdir(dir, { recursive: true });
  await writeFile(file, q.text);
  reviewing.add(id);
  let child: ChildProcess | null = null;
  const gone = () => { if (!res.writableEnded && child) void stop(child); };   // the page closed, or Cancel while it was read
  res.on('close', gone);
  try {
    const r = await run(t, TELL_SCRIPT, null, ['--read', '--section', q.section, '--text', file, '--reading', join(dir, 'reading.json'),
      ...(q.question ? ['--question', q.question] : []), ...(q.entry ? ['--entry', JSON.stringify(q.entry)] : [])],
      c => { child = c; reviews.set(id, c); }, q.section === 'paste' ? PASTE_MS : undefined);
    if (r.status !== 200) { await rm(dir, { recursive: true, force: true }); return send(res, r.status, r.body); }
    try { await writeFile(join(dir, 'review.json'), r.stdout); } catch (e) { if (missing(e)) return send(res, 404, { error: ANSWER_GONE }); throw e; }
    send(res, 200, { id, ...r.body });
  } finally { reviewing.delete(id); reviews.delete(id); res.off('close', gone); }
}

// one of the flow's writes to the record: they run one after another, each followed by a rebuild in the background. Refused while a
// report or a document is being added, which rewrites the record's files itself
function write(t: Pipeline, res: ServerResponse, work: () => Promise<{ status: number; body: unknown }>): Promise<void> | void {
  if (adding) return send(res, 409, { error: BUSY });
  const job = writing.then(async () => {
    const r = await work();
    if (r.status === 200) queueRebuild(t);
    return r;
  });
  writing = job.catch(() => { /* answered below */ });
  return job.then(r => send(res, r.status, r.body));
}
const tell = (t: Pipeline, args: string[]) => () => run(t, TELL_SCRIPT, null, args);

// adds a reviewed answer with the person's choices ({ id, choices })
async function aboutAdd(t: Pipeline, req: IncomingMessage, res: ServerResponse) {
  const q = await json(req);
  if (typeof q.id !== 'string' || !Array.isArray(q.choices)) return send(res, 400, { error: 'Send { id, choices }.' });
  const id = q.id, dir = join(UPLOADS, id), review = join(dir, 'review.json'), choices = join(dir, 'choices.json');
  if (!ID.test(id) || !(await exists(review))) return send(res, 404, { error: ANSWER_GONE });
  if (reviewing.has(id)) return send(res, 409, { error: REVIEWING });
  return write(t, res, async () => {
    // an answer added a moment ago by another request (a second click) is gone by now
    try { await writeFile(choices, JSON.stringify({ choices: q.choices })); } catch (e) { if (missing(e)) return { status: 404, body: { error: ANSWER_GONE } }; throw e; }
    const r = await run(t, TELL_SCRIPT, null, ['--add', '--review', review, '--choices', choices]);
    // an added answer is in the record now; a refused one stays, so that it can be settled and added again
    if (r.status === 200) await rm(dir, { recursive: true, force: true });
    return r;
  });
}

async function aboutFill(t: Pipeline, req: IncomingMessage, res: ServerResponse) {
  const q = await json(req);
  if (!isEntry(q.entry) || typeof q.field !== 'string' || q.value === undefined || q.value === null) return send(res, 400, { error: 'Send { entry, field, value }.' });
  // a grid's answer is an object, and goes as it is: {area: effect, ..., note}
  const value = typeof q.value === 'string' ? q.value : JSON.stringify(q.value);
  return write(t, res, tell(t, ['--fill', '--entry', JSON.stringify(q.entry), '--field', q.field, '--value', value]));
}

async function aboutClose(t: Pipeline, req: IncomingMessage, res: ServerResponse) {
  const q = await json(req);
  if (!isEntry(q.entry) || typeof q.field !== 'string' || (q.how !== 'unknown' && q.how !== 'skip')) return send(res, 400, { error: 'Send { entry, field, how }: how is unknown or skip.' });
  return write(t, res, tell(t, ['--close', '--entry', JSON.stringify(q.entry), '--field', q.field, '--how', q.how]));
}

async function aboutDone(t: Pipeline, req: IncomingMessage, res: ServerResponse) {
  const q = await json(req);
  if (typeof q.section !== 'string' || !SECTION.test(q.section)) return send(res, 400, { error: 'Send { section }.' });
  return write(t, res, tell(t, ['--done', '--section', q.section]));
}

async function aboutCorrect(t: Pipeline, req: IncomingMessage, res: ServerResponse) {
  const q = await json(req);
  const fields = q.fields && typeof q.fields === 'object' && !Array.isArray(q.fields) ? q.fields : null;
  if (!isEntry(q.entry) || (!fields && q.withdraw !== true)) return send(res, 400, { error: 'Send { entry, fields } or { entry, withdraw: true }.' });
  return write(t, res, tell(t, ['--correct', '--entry', JSON.stringify(q.entry), ...(q.withdraw === true ? ['--withdraw'] : ['--fields', JSON.stringify(fields)])]));
}

async function json(req: IncomingMessage): Promise<Record<string, unknown>> {
  try { const j = JSON.parse((await readBody(req))?.toString('utf8') ?? ''); return j && typeof j === 'object' ? j : {}; } catch { return {}; }
}

export function startIntake(o: { pipeline: string; vaults: Vaults; port: number }): Server {
  // a lab report or a document goes into the vault open now, and an order is cleared there; the pipeline rebuilds health.sqlite in its
  // folder, so a vault under another name can't take one
  const target = (what: string): Pipeline | string => {
    const path = o.vaults.current().path;
    return basename(path) === 'health.sqlite' ? { pipeline: o.pipeline, vaultDir: dirname(path) } : `${what} here: the pipeline rebuilds health.sqlite, and this vault is ${basename(path)}.`;
  };
  // the routes that change the vault, with what the refusal says when it can't take them
  const writes: Record<string, [string, (t: Pipeline, req: IncomingMessage, res: ServerResponse, url: URL) => Promise<void>]> = {
    '/intake/lab-report/review': ["Lab reports can't be added", review],
    '/intake/lab-report/add': ["Lab reports can't be added", (t, req, res) => addReport(t, req, res)],
    '/intake/document/review': ["Documents can't be added", reviewDocument],
    '/intake/document/add': ["Documents can't be added", (t, req, res) => addDocument(t, req, res)],
    '/intake/orders/clear': ["Orders can't be cleared", (t, req, res) => clearOrder(t, req, res)],
    '/intake/about/state': ["About you can't be filled in", aboutState],
    '/intake/about/read': ["About you can't be filled in", aboutRead],
    '/intake/about/add': ["About you can't be filled in", async (t, req, res) => { await aboutAdd(t, req, res); }],
    '/intake/about/fill': ["About you can't be filled in", async (t, req, res) => { await aboutFill(t, req, res); }],
    '/intake/about/close': ["About you can't be filled in", async (t, req, res) => { await aboutClose(t, req, res); }],
    '/intake/about/done': ["About you can't be filled in", async (t, req, res) => { await aboutDone(t, req, res); }],
    '/intake/about/correct': ["About you can't be filled in", async (t, req, res) => { await aboutCorrect(t, req, res); }],
  };
  const answer = (res: ServerResponse) => (r: { status: number; body: unknown }) => send(res, r.status, r.body);
  const server = createServer((req, res) => {
    (async () => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      // browsers send Origin on every post; only the app itself (the web app on 127.0.0.1 or localhost) may use this
      if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.origin ?? '')) return send(res, 403, { error: 'Not allowed from there.' });
      await sweep();
      if (req.method !== 'POST') return send(res, 404, { error: 'Not found.' });
      const p = url.pathname;
      if (Object.hasOwn(writes, p)) {
        const [what, handle] = writes[p];
        const t = target(what);
        if (typeof t === 'string') { req.resume(); return send(res, 409, { error: t }); }
        return handle(t, req, res, url);
      }
      if (p === '/intake/document/cancel' || p === '/intake/about/cancel') return cancelDocument(req, res, url);   // an answer being read is kept as an upload is
      if (p === '/intake/exports/file') return addFile({ pipeline: o.pipeline, uploads: UPLOADS }, req, url).then(answer(res));
      if (p === '/intake/exports/remove') return removeFile({ uploads: UPLOADS }, await json(req)).then(answer(res));
      if (p === '/intake/exports/build') return build({ pipeline: o.pipeline, uploads: UPLOADS }, await json(req)).then(answer(res));
      if (p === '/intake/exports/status') { req.resume(); return answer(res)(status()); }
      if (p === '/intake/vaults') { req.resume(); return send(res, 200, { current: o.vaults.current().id, vaults: o.vaults.list() }); }
      if (p === '/intake/vaults/open') {
        const q = await json(req);
        if (typeof q.id !== 'string' || !o.vaults.open(q.id)) return send(res, 404, { error: 'There is no vault of that id.' });
        return send(res, 200, { current: o.vaults.current().id });
      }
      req.resume(); send(res, 404, { error: 'Not found.' });
    })().catch(e => { if (!res.headersSent) send(res, 500, { error: String(e?.message ?? e) }); else res.end(); });
  });
  // a busy port (a second copy running) must not take the API server down with it
  server.on('error', e => console.error(`Intake helper is off: ${e.message}`));
  server.listen(o.port, '127.0.0.1', () => console.log(`Intake helper on http://127.0.0.1:${o.port}`));
  return server;
}

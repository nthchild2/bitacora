// The intake helper: takes a lab report PDF and hands it to the vault pipeline's command (add_lab_report.py), builds a new vault from a
// person's exports (exports.ts), and switches which vault the app shows (vaults.ts).
// It is separate from the API server, which stays read-only. It binds to 127.0.0.1 and answers only the app's own pages.
import { createServer, type IncomingMessage, type ServerResponse, type Server } from 'node:http';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { addFile, build, removeFile, status, sweepBatches } from './exports.ts';
import type { Vaults } from './vaults.ts';
import { mkdir, writeFile, readdir, rm, stat } from 'node:fs/promises';

const MAX_BYTES = 20 * 1024 * 1024;
const KEEP_MS = 30 * 60 * 1000;
const UPLOADS = join(tmpdir(), 'bitacora-intake');
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[0-9a-f-]{36}$/;

type Result = { status: number; body: Record<string, unknown> };
type Lab = { pipeline: string; vaultDir: string };

let adding = false; // one add at a time: it rebuilds part of the vault

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

// the chosen file's name reduced to a harmless basename, since the kept file is named after it: letters of any language, digits, spaces
// and . _ - ( ) stay (so "Química (1).pdf" is kept as the pipeline's own command would keep it), anything else becomes _, and the name
// before .pdf is cut to 150 bytes
function safeName(raw: string | undefined): string {
  let n = raw ?? '';
  try { n = decodeURIComponent(n); } catch { /* keep it as sent */ }
  n = (n.split(/[\\/]/).pop() ?? '').normalize('NFC').replace(/[^\p{L}\p{M}\p{N}._ ()-]/gu, '_').replace(/^\.+/, '').trim();
  const [, stem, ext] = /^(.*?)(\.pdf)?$/i.exec(n) ?? ['', '', undefined];
  let base = '';
  for (const ch of stem) { if (Buffer.byteLength(base + ch) > 150) break; base += ch; }
  base = base.trim();
  return base ? `${base}${ext ?? '.pdf'}` : 'report.pdf';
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

// drops lab uploads nobody added within 30 minutes (export batches keep longer: see exports.ts)
async function sweep() {
  await sweepBatches(UPLOADS);
  try {
    for (const d of await readdir(UPLOADS)) {
      if (!ID.test(d)) continue;
      const p = join(UPLOADS, d);
      if (Date.now() - (await stat(p)).mtimeMs > KEEP_MS) await rm(p, { recursive: true, force: true });
    }
  } catch { /* nothing uploaded yet */ }
}

function run(o: Lab, file: string, args: string[]): Promise<Result> {
  return new Promise(ok => {
    // the pipeline finds the person's record through VAULT_HOME; a VAULT_RECORD left in this server's environment would send the add
    // into another person's record and originals, so it is cleared
    execFile('python3', ['-I', join(o.pipeline, 'loaders', 'add_lab_report.py'), file, '--json', ...args],
      { env: { ...process.env, VAULT_HOME: o.vaultDir, VAULT_RECORD: '' }, timeout: 10 * 60 * 1000, maxBuffer: 10 * 1024 * 1024 },
      (err, stdout, stderr) => {
        let json: Record<string, unknown> | null = null;
        try { const j = JSON.parse(stdout); if (j && typeof j === 'object') json = j; } catch { /* a crash leaves stdout empty */ }
        if (json && !err) return ok({ status: 200, body: json });
        if (json && typeof json.error === 'string') return ok({ status: 422, body: json });
        const tail = String(stderr || err?.message || '').trim().split('\n').slice(-3).join('\n');
        ok({ status: 500, body: { error: tail || 'The lab report command failed.' } });
      });
  });
}

async function review(o: Lab, req: IncomingMessage, res: ServerResponse, url: URL) {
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
  const r = await run(o, file, date ? ['--date', date] : []);
  // a rejected file is not kept; a read one waits for the add
  if (r.status !== 200) await rm(dir, { recursive: true, force: true });
  send(res, r.status, r.status === 200 ? { id, ...r.body } : r.body);
}

async function addReport(o: Lab, req: IncomingMessage, res: ServerResponse) {
  const raw = await readBody(req);
  let q: { id?: unknown; date?: unknown } = {};
  try { q = JSON.parse(raw?.toString('utf8') ?? ''); } catch { /* checked below */ }
  if (typeof q.id !== 'string' || typeof q.date !== 'string' || !DATE.test(q.date)) return send(res, 400, { error: 'Send { id, date }.' });
  const dir = ID.test(q.id) ? join(UPLOADS, q.id) : null;
  const name = dir ? (await readdir(dir).catch(() => []))[0] : undefined;
  if (!dir || !name) return send(res, 404, { error: 'That upload is unknown or has expired. Choose the file again.' });
  if (adding) return send(res, 409, { error: 'Another report is being added. Try again in a moment.' });
  adding = true;
  try {
    const r = await run(o, join(dir, name), ['--date', q.date, '--add']);
    if (r.status === 200) await rm(dir, { recursive: true, force: true });
    send(res, r.status, r.body);
  } finally { adding = false; }
}

async function json(req: IncomingMessage): Promise<Record<string, unknown>> {
  try { const j = JSON.parse((await readBody(req))?.toString('utf8') ?? ''); return j && typeof j === 'object' ? j : {}; } catch { return {}; }
}

export function startIntake(o: { pipeline: string; vaults: Vaults; port: number }): Server {
  // a lab report goes into the vault open now; the pipeline rebuilds health.sqlite in its folder, so a vault under another name can't take one
  const lab = (): Lab | string => {
    const path = o.vaults.current().path;
    return basename(path) === 'health.sqlite' ? { pipeline: o.pipeline, vaultDir: dirname(path) } : `Lab reports can't be added here: the pipeline rebuilds health.sqlite, and this vault is ${basename(path)}.`;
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
      if (p === '/intake/lab-report/review' || p === '/intake/lab-report/add') {
        const l = lab();
        if (typeof l === 'string') { req.resume(); return send(res, 409, { error: l }); }
        return p.endsWith('/review') ? review(l, req, res, url) : addReport(l, req, res);
      }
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

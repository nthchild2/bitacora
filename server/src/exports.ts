// Building a new vault from a person's exports: each file is uploaded on its own (streamed to disk, since an Apple export or a CPAP card
// runs to gigabytes), checked by the pipeline's intake.py --check, then the build runs intake.py in the background while the page asks
// how far it got. One build at a time. The new vault's folder is under vaultsDir(); a failed build leaves nothing there.
import type { IncomingMessage } from 'node:http';
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createWriteStream, existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline as pipe } from 'node:stream/promises';
import { vaultsDir, type Built } from './vaults.ts';

export const MAX_EXPORT_BYTES = 16 * 1024 ** 3;
const BATCH = /^exports-[0-9a-f-]{36}$/;
const ZONE = /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){1,2}$|^UTC$/;
/** The steps intake.py runs, as its --json mode names them on stderr ("Running <script> [part]"): the exports into the vault, six summaries
 *  worked out from it, scan previews, the record, and the record into the vault. */
const STEPS = 10;

export interface ExportFile { name: string; kind: 'apple' | 'cpap' | 'cpap_earlier' | 'fit'; label: string; bytes: number }
/** Kinds of which a vault takes one: intake reads several CPAP cards (the newest is read, the others fill older nights) and copies. */
const ONE_OF = ['apple', 'fit'];
export interface Job {
  id: string; name: string; folder: string; state: 'running' | 'done' | 'failed'; started: string; ended: string | null;
  step: number; steps: number; now: string | null; log: string[];
  result: (Built & { id: string }) | null; error: string | null; needs: 'tz' | null;
}
type Answer = { status: number; body: unknown };

let job: Job | null = null;
// the pipeline's own variables never pass through from this server's environment: intake sets the ones it needs for the person it was given
const env = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !['VAULT_RECORD', 'VAULT_DB', 'VAULT_HOME', 'VAULT_LOADING'].includes(k) && !k.startsWith('VAULT_GIVEN_')));

/** A harmless basename for a kept file, its extension kept. */
export function fileName(raw: string | undefined): string {
  let n = raw ?? '';
  try { n = decodeURIComponent(n); } catch { /* keep it as sent */ }
  n = (n.split(/[\\/]/).pop() ?? '').normalize('NFC').replace(/[^\p{L}\p{M}\p{N}._ ()-]/gu, '_').replace(/^\.+/, '').trim();
  let out = '';
  for (const ch of n) { if (Buffer.byteLength(out + ch) > 180) break; out += ch; }
  return out.trim() || 'export.zip';
}

/** The folder name for a vault called that: lowercase letters, digits and dashes. */
export const slug = (name: string) => name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);

function check(pipeline: string, file: string): Promise<{ kind: ExportFile['kind'] | null; label?: string; reason?: string } | null> {
  return new Promise(ok => execFile('python3', ['-I', join(pipeline, 'loaders', 'intake.py'), '--check', file], { env: env(), timeout: 120_000 },
    (err, stdout) => { try { ok(err ? null : JSON.parse(stdout)[0]); } catch { ok(null); } }));
}

export async function listBatch(uploads: string, batch: string): Promise<ExportFile[]> {
  if (!BATCH.test(batch)) return [];
  const meta = join(uploads, batch, '.meta');
  try { return (await Promise.all((await readdir(meta)).sort().map(async f => JSON.parse(await readFile(join(meta, f), 'utf8'))))) as ExportFile[]; }
  catch { return []; }
}

/** Takes one uploaded file into a batch (a new one without ?batch=), checks what it is, and keeps it only when intake can read it. */
export async function addFile(o: { pipeline: string; uploads: string }, req: IncomingMessage, url: URL): Promise<Answer> {
  const given = url.searchParams.get('batch');
  if (given !== null && !BATCH.test(given)) return { status: 400, body: { error: 'Unknown batch.' } };
  const batch = given ?? `exports-${randomUUID()}`;
  const dir = join(o.uploads, batch);
  if (given !== null && !existsSync(dir)) return { status: 404, body: { error: 'Those uploads expired. Start again.' } };
  if (given !== null && busy(given)) return { status: 409, body: { error: 'This batch is being built.' } };
  await mkdir(dir, { recursive: true });
  const name = fileName(req.headers['x-file-name'] as string | undefined);
  const file = join(dir, name);
  if (existsSync(file)) return { status: 409, body: { error: `${name} is already here.` } };
  let n = 0;
  const count = new Transform({ transform(c: Buffer, _e, done) { n += c.length; done(n > MAX_EXPORT_BYTES ? new Error('too big') : null, c); } });
  try { await pipe(req, count, createWriteStream(file)); }
  catch { await rm(file, { force: true }); return { status: n > MAX_EXPORT_BYTES ? 413 : 400, body: { error: n > MAX_EXPORT_BYTES ? 'The file is over 16 GB.' : 'The upload stopped before the end.' } }; }
  const seen = await check(o.pipeline, file);
  if (!seen?.kind) {
    await rm(file, { force: true });
    if (!given) await rm(dir, { recursive: true, force: true });
    return { status: 422, body: { error: `${name}: ${seen?.reason ?? 'could not be read'}.` } };
  }
  const others = await listBatch(o.uploads, batch);
  const twin = ONE_OF.includes(seen.kind) ? others.find(f => f.kind === seen.kind) : undefined;
  if (twin) { await rm(file, { force: true }); return { status: 409, body: { error: `${name} is another ${seen.label}; ${twin.name} is already here. Remove it first to use this one.` } }; }
  const kept: ExportFile = { name, kind: seen.kind, label: seen.label ?? seen.kind, bytes: n };
  await mkdir(join(dir, '.meta'), { recursive: true });
  await writeFile(join(dir, '.meta', `${name}.json`), JSON.stringify(kept));
  return { status: 200, body: { batch, file: kept, files: [...others, kept] } };
}

export async function removeFile(o: { uploads: string }, q: { batch?: unknown; name?: unknown }): Promise<Answer> {
  if (typeof q.batch !== 'string' || !BATCH.test(q.batch) || typeof q.name !== 'string') return { status: 400, body: { error: 'Send { batch, name }.' } };
  if (busy(q.batch)) return { status: 409, body: { error: 'This batch is being built.' } };
  const name = fileName(q.name);
  await rm(join(o.uploads, q.batch, name), { force: true }); await rm(join(o.uploads, q.batch, '.meta', `${name}.json`), { force: true });
  return { status: 200, body: { batch: q.batch, files: await listBatch(o.uploads, q.batch) } };
}

/** Starts building a vault named `name` from a batch; the page follows it through status(). */
export async function build(o: { pipeline: string; uploads: string }, q: { batch?: unknown; name?: unknown; tz?: unknown }): Promise<Answer> {
  if (typeof q.batch !== 'string' || !BATCH.test(q.batch)) return { status: 400, body: { error: 'Send { batch, name }.' } };
  const name = typeof q.name === 'string' ? q.name.trim() : '';
  if (!name || name.length > 80) return { status: 400, body: { error: 'Give the vault a name.' } };
  const tz = typeof q.tz === 'string' && q.tz ? q.tz : null;
  if (tz && !ZONE.test(tz)) return { status: 400, body: { error: 'The time zone must look like America/Mexico_City.' } };
  if (job?.state === 'running') return { status: 409, body: { error: `${job.name} is still being built.` } };
  const files = await listBatch(o.uploads, q.batch);
  if (!files.length) return { status: 404, body: { error: 'Those uploads expired or are empty. Add the files again.' } };
  const id = slug(name);
  if (!id) return { status: 400, body: { error: 'Use letters or digits in the name.' } };
  const folder = join(vaultsDir(), id);
  if (existsSync(folder)) return { status: 409, body: { error: `There is already a vault called ${name}. Choose another name.` } };
  await mkdir(vaultsDir(), { recursive: true });
  job = { id: q.batch, name, folder, state: 'running', started: new Date().toISOString(), ended: null, step: 0, steps: STEPS, now: null, log: [], result: null, error: null, needs: null };
  run(o, job, files.map(f => join(o.uploads, q.batch as string, f.name)), tz);
  return { status: 202, body: job };
}

function run(o: { pipeline: string; uploads: string }, j: Job, files: string[], tz: string | null) {
  const p = spawn('python3', ['-I', join(o.pipeline, 'loaders', 'intake.py'), j.folder, ...files, '--json', ...(tz ? ['--tz', tz] : [])], { env: env() });
  let out = '', rest = '';
  p.stdout.on('data', d => { out += d; });
  p.stderr.on('data', d => {
    const lines = (rest + d).split('\n'); rest = lines.pop() ?? '';
    for (const l of lines.map(x => x.trim()).filter(Boolean)) {
      const m = /^Running (\S+)(?: (load|record))?$/.exec(l);
      if (m) { j.step++; j.now = m[2] ? `${m[1]} ${m[2]}` : m[1]; }
      j.log.push(l); if (j.log.length > 200) j.log.shift();
    }
  });
  p.on('error', e => finish(o, j, null, `Could not start python3: ${e.message}`));
  p.on('close', code => {
    let answer: Record<string, unknown> | null = null;
    try { answer = JSON.parse(out); } catch { /* a crash leaves stdout empty */ }
    if (code === 0 && answer && typeof answer.vault === 'string') return finish(o, j, answer, null);
    if (answer?.needs === 'tz') j.needs = 'tz';
    finish(o, j, null, typeof answer?.error === 'string' ? answer.error : (j.log.slice(-3).join('\n') || `intake.py stopped (exit ${code}).`));
  });
}

async function finish(o: { uploads: string }, j: Job, answer: Record<string, unknown> | null, error: string | null) {
  if (j.state !== 'running') return;
  if (answer) {
    const built: Built = { name: j.name, built: new Date().toISOString(), read: (answer.read as string[]) ?? [], left_out: (answer.left_out as string[]) ?? [], home_time_zone: String(answer.home_time_zone ?? '') };
    await writeFile(join(j.folder, 'bitacora.json'), JSON.stringify(built, null, 1));
    await rm(join(o.uploads, j.id), { recursive: true, force: true }); // intake kept its own copies in the vault's originals
    Object.assign(j, { state: 'done', ended: new Date().toISOString(), now: null, result: { ...built, id: j.folder.split(/[\\/]/).pop()! } });
  } else {
    await rm(j.folder, { recursive: true, force: true }); // a failed build leaves no half-built vault; the uploads stay for another try
    Object.assign(j, { state: 'failed', ended: new Date().toISOString(), now: null, error });
  }
}

export const status = (): Answer => ({ status: 200, body: job ?? { state: 'none' } });

/** Whether the sweep may drop this upload folder: never the batch being built. */
export const busy = (dir: string) => job?.state === 'running' && job.id === dir;

/** Drops export batches nobody touched for a day (their files can be large, but a slow upload must not lose them). */
export async function sweepBatches(uploads: string) {
  try {
    for (const d of await readdir(uploads)) {
      if (!BATCH.test(d) || busy(d)) continue;
      const p = join(uploads, d);
      const times = await Promise.all((await readdir(p, { recursive: true })).map(async f => (await stat(join(p, f))).mtimeMs));
      if (Date.now() - Math.max((await stat(p)).mtimeMs, ...times) > 24 * 3600 * 1000) await rm(p, { recursive: true, force: true });
    }
  } catch { /* nothing uploaded yet */ }
}

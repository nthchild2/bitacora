// Scan volumes for the 3D viewer: reads a series of original DICOM slices from the vault's folder and stacks them into one block of values.
// Only series whose slices are thin and many are offered, so nothing has to be invented between slices.
// The block is averaged down by whole-number factors to a size a browser can hold, and kept in the app's cache, never in the vault.
import { readFileSync, writeFileSync, existsSync, mkdirSync, statSync, readdirSync, unlinkSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import type { Vault } from 'vault-kit/server';

type Row = Record<string, any>;
const all = (db: Vault['db'], sql: string, ...p: any[]) => db.prepare(sql).all(...p) as Row[];

const VERSION = 4;                 // bump when the stored form of a volume changes
const MAX_VOXELS = 56e6;           // what a browser holds comfortably as a 16-bit 3D texture
const MIN_SLICES = 40, MAX_THICK = 2.5; // mm; fewer slices, or slices thicker than this and than twice their pixel size, stay slice-only
export const VOLUME_DIR = join(homedir(), '.bitacora', 'cache', 'volumes');

// ---------------------------------------------------------------- DICOM, just enough to read a slice

interface Slice {
  ts: string; rows: number; cols: number; bitsAllocated: number; bitsStored: number; signed: boolean; samples: number;
  slope: number; intercept: number; rescaleType: string | null; pos: number[] | null; orient: number[] | null; spacing: number[] | null; thickness: number | null;
  instance: number; modality: string | null; study: string | null; units: string | null; pixel: Uint8Array | null; encapsulated: boolean;
}

const LONG_VR = new Set(['OB', 'OW', 'OF', 'SQ', 'UT', 'UN', 'OD', 'OL', 'UC', 'UR', 'OV', 'SV', 'UV']);
const UNDEFINED = 0xffffffff;

function readSlice(buf: Buffer): Slice {
  let p = buf.length > 132 && buf.toString('latin1', 128, 132) === 'DICM' ? 132 : 0;
  const s: Slice = { ts: '1.2.840.10008.1.2', rows: 0, cols: 0, bitsAllocated: 16, bitsStored: 16, signed: false, samples: 1, slope: 1, intercept: 0, rescaleType: null,
    pos: null, orient: null, spacing: null, thickness: null, instance: 0, modality: null, study: null, units: null, pixel: null, encapsulated: false };
  const str = (a: number, n: number) => buf.toString('latin1', a, a + n).replace(/[\0 ]+$/, '').trim();
  const nums = (a: number, n: number) => str(a, n).split('\\').map(Number);

  // the file's own header is always written with explicit types
  while (p + 8 <= buf.length && buf.readUInt16LE(p) === 0x0002) {
    const el = buf.readUInt16LE(p + 2), vr = buf.toString('latin1', p + 4, p + 6);
    let len: number, at: number;
    if (LONG_VR.has(vr)) { len = buf.readUInt32LE(p + 8); at = p + 12; } else { len = buf.readUInt16LE(p + 6); at = p + 8; }
    if (el === 0x0010) s.ts = str(at, len);
    p = at + len;
  }
  if (s.ts === '1.2.840.10008.1.2.2' || s.ts === '1.2.840.10008.1.2.1.99') throw new Error(`transfer syntax ${s.ts} is not supported`);
  const explicit = s.ts !== '1.2.840.10008.1.2';

  // walks elements from `from`; returns where it stopped. Inside sequences nothing is kept, only skipped correctly.
  const walk = (from: number, end: number, top: boolean): number => {
    let q = from;
    while (q + 8 <= end) {
      const group = buf.readUInt16LE(q), el = buf.readUInt16LE(q + 2);
      if (group === 0xfffe) { // item or sequence delimiters end the current level
        if (el === 0xe00d || el === 0xe0dd) return q + 8;
      }
      let len: number, at: number, vr = '';
      if (explicit && group !== 0xfffe) {
        vr = buf.toString('latin1', q + 4, q + 6);
        if (LONG_VR.has(vr)) { len = buf.readUInt32LE(q + 8); at = q + 12; } else { len = buf.readUInt16LE(q + 6); at = q + 8; }
      } else { len = buf.readUInt32LE(q + 4); at = q + 8; }
      const tag = group * 0x10000 + el;
      if (top && tag === 0x7fe00010) {
        if (len === UNDEFINED) { // compressed: a table of offsets, then the image in one or more fragments
          const parts: Buffer[] = []; let r = at, first = true;
          while (r + 8 <= end) {
            const g = buf.readUInt16LE(r), e = buf.readUInt16LE(r + 2), n = buf.readUInt32LE(r + 4);
            if (g !== 0xfffe || e !== 0xe000) break;
            if (!first) parts.push(buf.subarray(r + 8, r + 8 + n));
            first = false; r += 8 + n;
          }
          s.pixel = parts.length === 1 ? parts[0] : Buffer.concat(parts); s.encapsulated = true;
        } else s.pixel = buf.subarray(at, at + len);
        return end;
      }
      if (len === UNDEFINED) { // a sequence of unknown length: its items, each a nested list of elements
        let r = at;
        while (r + 8 <= end) {
          const g = buf.readUInt16LE(r), e = buf.readUInt16LE(r + 2), n = buf.readUInt32LE(r + 4);
          if (g === 0xfffe && e === 0xe0dd) { r += 8; break; }
          if (g === 0xfffe && e === 0xe000) r = n === UNDEFINED ? walk(r + 8, end, false) : r + 8 + n;
          else break;
        }
        q = r; continue;
      }
      if (top) switch (tag) {
        case 0x00080060: s.modality = str(at, len); break;
        case 0x00081030: s.study = str(at, len); break;
        case 0x00180050: s.thickness = Number(str(at, len)); break;
        case 0x00200013: s.instance = Number(str(at, len)) || 0; break;
        case 0x00200032: s.pos = nums(at, len); break;
        case 0x00200037: s.orient = nums(at, len); break;
        case 0x00280002: s.samples = buf.readUInt16LE(at); break;
        case 0x00280010: s.rows = buf.readUInt16LE(at); break;
        case 0x00280011: s.cols = buf.readUInt16LE(at); break;
        case 0x00280030: s.spacing = nums(at, len); break;
        case 0x00280100: s.bitsAllocated = buf.readUInt16LE(at); break;
        case 0x00280101: s.bitsStored = buf.readUInt16LE(at); break;
        case 0x00280103: s.signed = buf.readUInt16LE(at) === 1; break;
        case 0x00281052: s.intercept = Number(str(at, len)); break;
        case 0x00281053: s.slope = Number(str(at, len)) || 1; break;
        case 0x00281054: s.rescaleType = str(at, len) || null; break;
        case 0x00541001: s.units = str(at, len) || null; break;
      }
      q = at + len;
    }
    return q;
  };
  walk(p, buf.length, true);
  return s;
}

// ---------------------------------------------------------------- lossless JPEG (the form scanners use to pack 16-bit slices)

/** Decodes one lossless JPEG frame (SOF3, one component) into `out`, row by row. */
function losslessJpeg(d: Uint8Array, out: Uint16Array, rows: number, cols: number): void {
  let p = 0, precision = 16, width = 0, height = 0, restart = 0, predictor = 1, pt = 0, scan = -1;
  const lens = new Uint8Array(65536), syms = new Uint8Array(65536); // one table: a single component uses a single table
  const tables = new Map<number, { bits: Uint8Array; vals: Uint8Array }>();
  let table = 0;
  if (d[0] !== 0xff || d[1] !== 0xd8) throw new Error('not a JPEG');
  p = 2;
  while (p + 4 <= d.length && scan < 0) {
    if (d[p] !== 0xff) { p++; continue; }
    const m = d[p + 1], n = (d[p + 2] << 8) | d[p + 3];
    if (m === 0xc3) { precision = d[p + 4]; height = (d[p + 5] << 8) | d[p + 6]; width = (d[p + 7] << 8) | d[p + 8]; if (d[p + 9] !== 1) throw new Error('more than one component'); }
    else if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) throw new Error('not a lossless JPEG');
    else if (m === 0xc4) {
      let q = p + 4; const end = p + 2 + n;
      while (q < end) {
        const id = d[q] & 15, bits = d.subarray(q + 1, q + 17); let total = 0; for (let i = 0; i < 16; i++) total += bits[i];
        tables.set(id, { bits, vals: d.subarray(q + 17, q + 17 + total) }); q += 17 + total;
      }
    } else if (m === 0xdd) restart = (d[p + 4] << 8) | d[p + 5];
    else if (m === 0xda) { const ns = d[p + 4]; table = d[p + 6] >> 4; predictor = d[p + 5 + 2 * ns]; pt = d[p + 7 + 2 * ns] & 15; scan = p + 2 + n; }
    p += 2 + n;
  }
  if (scan < 0 || width !== cols || height !== rows) throw new Error('JPEG frame does not match the slice');
  const t = tables.get(table); if (!t) throw new Error('missing Huffman table');
  { // every 16-bit prefix maps to the code it starts with
    let code = 0, k = 0;
    for (let len = 1; len <= 16; len++) {
      for (let i = 0; i < t.bits[len - 1]; i++, k++, code++) {
        const from = code << (16 - len), to = (code + 1) << (16 - len);
        lens.fill(len, from, to); syms.fill(t.vals[k], from, to);
      }
      code <<= 1;
    }
  }
  let acc = 0, nbits = 0; p = scan; let ended = false;
  const fill = () => {
    while (nbits <= 24) {
      let b = 0;
      if (!ended && p < d.length) {
        b = d[p];
        if (b === 0xff) { if (d[p + 1] === 0) p += 2; else { ended = true; b = 0; } } else p++;
      }
      acc = (acc << 8) | b; nbits += 8;
    }
  };
  const start = 1 << (precision - pt - 1), per = restart || rows * cols;
  let left = 0, count = 0, top = 0; // top: the line the current interval began on, which predicts from the left only
  for (let y = 0, i = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++, i++) {
      if (count === per) { // restart marker: bytes realign and prediction starts over
        nbits = 0; acc = 0; ended = false;
        while (p + 1 < d.length && !(d[p] === 0xff && d[p + 1] >= 0xd0 && d[p + 1] <= 0xd7)) p++;
        p += 2; count = 0; top = y;
      }
      fill();
      const peek = (acc >>> (nbits - 16)) & 0xffff, len = lens[peek], cat = syms[peek];
      if (!len) throw new Error('bad Huffman code');
      nbits -= len;
      let diff = 0;
      if (cat === 16) diff = 32768;
      else if (cat) {
        fill();
        const v = (acc >>> (nbits - cat)) & ((1 << cat) - 1); nbits -= cat;
        diff = v < (1 << (cat - 1)) ? v - (1 << cat) + 1 : v;
      }
      let pred: number;
      if (count === 0) pred = start;
      else if (y === top) pred = left;
      else if (x === 0) pred = out[i - cols] >> pt;
      else {
        const a = left, b = out[i - cols] >> pt, c = out[i - cols - 1] >> pt;
        pred = predictor === 1 ? a : predictor === 2 ? b : predictor === 3 ? c : predictor === 4 ? a + b - c
          : predictor === 5 ? a + ((b - c) >> 1) : predictor === 6 ? b + ((a - c) >> 1) : (a + b) >> 1;
      }
      left = (pred + diff) & 0xffff;
      out[i] = left << pt;
      count++;
    }
  }
}

// ---------------------------------------------------------------- which series can be shown in 3D

export interface VolumeSeries { date: string; number: string; series: string; modality: string; n: number; rows: number; cols: number; study: string | null; title: string | null; studyId: string | null }

/** Which scanner modalities a study card's own wording covers: "CT" and "CBCT" hold CT series, "MRI" holds MR, "PET-CT" holds both PET and CT. */
const covers = (label: string | null, modality: string) => { const l = (label ?? '').toUpperCase(); return modality === 'CT' ? l.includes('CT') : modality === 'MR' ? l.includes('MR') : modality === 'PT' ? l.includes('PET') : false; };

/** Series with enough slices that are thin, or no thicker than twice their pixel size: the ones where a block of values is what the scanner recorded, not a guess. */
export function volumes(v: Vault): VolumeSeries[] {
  if (!v.has('dicom_files')) return [];
  const cards = v.has('studies') ? all(v.db, 'SELECT image_id AS id, date, image_title AS title, modality FROM studies WHERE image_id IS NOT NULL') : [];
  const listed = v.has('studies') ? all(v.db, 'SELECT date, type, name FROM studies') : [];
  return all(v.db, `SELECT substr(date,1,4) || '-' || substr(date,5,2) || '-' || substr(date,7,2) AS date, series_number AS number, coalesce(series, '') AS series, max(modality) AS modality,
      count(*) AS n, min(rows) AS rows, min(cols) AS cols, max(study) AS study FROM dicom_files
      WHERE date IS NOT NULL AND modality IN ('CT', 'MR', 'PT') AND CAST(coalesce(frames, 0) AS INTEGER) <= 1
      GROUP BY date, series_number, series
      HAVING count(*) >= ? AND min(rows) = max(rows) AND min(cols) = max(cols) AND max(CAST(slice_thickness AS REAL)) > 0
        AND (max(CAST(slice_thickness AS REAL)) <= ? OR max(CAST(slice_thickness AS REAL)) <= 2 * min(CAST(pixel_spacing AS REAL)))
      ORDER BY date DESC, count(*) DESC`, MIN_SLICES, MAX_THICK)
    .map(r => {
      const card = cards.find(c => c.date === r.date && covers(c.modality, r.modality));
      // without a card of its own, a study takes its name from the vault's list of studies when that list names one for the day
      const named = listed.filter(x => x.date === r.date && covers(x.type, r.modality));
      return { ...r, title: card?.title ?? (named.length === 1 ? `${named[0].name} ${named[0].type}` : null), studyId: card?.id ?? null };
    }) as VolumeSeries[];
}

// ---------------------------------------------------------------- building one volume

export interface VolumeHeader {
  id: string; date: string; number: string; series: string; modality: string | null; study: string | null;
  dims: [number, number, number]; spacing: [number, number, number];      // voxels, and their size in mm, along the block's own three axes
  dir: number[];                                                            // those axes as directions in the patient (x to the left, y to the back, z to the head), 9 numbers
  oriented: boolean;                                                        // false when the scan does not say how it lies in the patient
  range: [number, number]; unit: string; peak: number;                      // stored values run 0..1 over this range; brighter ones, up to the peak, are stored above 1
  version: number;
  hist: number[];                                                           // how many voxels fall in each of 256 equal steps of the range
  slices: number; source: { rows: number; cols: number; pixel: [number, number]; step: number }; factors: [number, number, number];
  uneven: boolean; tilt: number;                                            // slice spacing that varies, and the angle between the stacking direction and the slice normal
}

/** The units a PET scan can state for its values, in plain form; any other (such as counts relative to an unstated scale) is shown without a unit. */
const PET_UNITS: Record<string, string> = { BQML: 'Bq/mL', CNTS: 'counts', GML: 'g/mL' };
const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: number[]) => { const n = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / n, a[1] / n, a[2] / n]; };

/** 0..65535 to the half-float bits of the same value over 0..1, so the browser can load the block as a filterable 16-bit float texture. */
const HALF = (() => {
  const lut = new Uint16Array(65536), f = new Float32Array(1), u = new Uint32Array(f.buffer);
  for (let i = 0; i < 65536; i++) {
    f[0] = i / 65535; const x = u[0], e = ((x >> 23) & 0xff) - 127 + 15, m = x & 0x7fffff;
    if (i === 0) lut[i] = 0;
    else if (e <= 0) lut[i] = (m | 0x800000) >> (14 - e); // too small for a normal half: stored without its leading 1
    else lut[i] = (e << 10) | (m >> 13);
  }
  return lut;
})();

const f1 = new Float32Array(1), u1 = new Uint32Array(f1.buffer);
/** The half-float bits of a value of 1 or more. */
const halfOf = (v: number) => { f1[0] = v; const x = u1[0], e = ((x >> 23) & 0xff) - 112; return e >= 31 ? 0x7bff : (e << 10) | ((x & 0x7fffff) >> 13); };

/** The folder the vault's file paths are relative to: beside the database, or one level up. */
function rootOf(v: Vault, sample: string): string | null {
  for (const r of [dirname(v.path), dirname(dirname(v.path))]) if (existsSync(join(r, sample))) return r;
  return null;
}

const known = new Map<string, VolumeHeader>();

/** Blocks stored in an older form cannot be used again: they are cleared from the cache when the server starts. */
function prune() {
  if (!existsSync(VOLUME_DIR)) return;
  const names = readdirSync(VOLUME_DIR), keep = new Set<string>();
  for (const n of names.filter(x => x.endsWith('.json'))) {
    try { if ((JSON.parse(readFileSync(join(VOLUME_DIR, n), 'utf8')) as VolumeHeader).version === VERSION) keep.add(n.slice(0, -5)); } catch { /* unreadable: cleared */ }
  }
  for (const n of names) if (/^[0-9a-f]{16}\.(json|bin)$/.test(n) && !keep.has(n.slice(0, 16))) unlinkSync(join(VOLUME_DIR, n));
}
if (isMainThread) prune();

type Built = VolumeHeader | { error: string };
interface Job { id: string; date: string; number: string; series: string; files: string[] }
const pending = new Map<string, Promise<Built>>();

/** The header of a series' block. A block not built yet is built on a background thread, so the other screens keep answering meanwhile. */
export function volume(v: Vault, date: string, number: string, series: string): Built | Promise<Built> {
  if (!v.has('dicom_files') || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: 'No such scan.' };
  const ok = volumes(v).find(s => s.date === date && s.number === number && s.series === series);
  if (!ok) return { error: 'This series cannot be shown in 3D: its slices are too few or too far apart.' };
  const paths = all(v.db, "SELECT path FROM dicom_files WHERE date=? AND series_number=? AND coalesce(series, '')=? ORDER BY instance", date.replace(/-/g, ''), number, series).map(r => r.path as string);
  const root = rootOf(v, paths[0]);
  if (!root) return { error: 'The original image files of this scan are not where the vault says they are.' };
  const files = paths.map(rel => { const f = resolve(root, rel); if (!(f + sep).startsWith(root + sep)) throw new Error('path outside the vault'); return f; });
  const stamp = files.map(f => { const st = statSync(f); return `${f}:${st.size}:${st.mtimeMs}`; }).join('\n');
  const id = createHash('sha256').update(`${VERSION}\n${MAX_VOXELS}\n${stamp}`).digest('hex').slice(0, 16);
  const headFile = join(VOLUME_DIR, id + '.json'), dataFile = join(VOLUME_DIR, id + '.bin');
  if (existsSync(headFile) && existsSync(dataFile)) { // built before, and still in the cache
    const h = known.get(id) ?? (JSON.parse(readFileSync(headFile, 'utf8')) as VolumeHeader);
    known.set(id, h); return h;
  }
  let run = pending.get(id);
  if (!run) {
    run = new Promise<Built>(done => {
      const w = new Worker(new URL(import.meta.url), { workerData: { volumeJob: { id, date, number, series, files } satisfies Job } });
      // the thread may send other notes of its own (a file watcher's, for one), so only the tagged answer counts
      w.on('message', (m: { volumeBuilt?: Built }) => { const h = m?.volumeBuilt; if (!h) return; if ('id' in h) known.set(id, h); done(h); });
      w.once('error', e => { console.error(e); done({ error: 'The scan could not be prepared.' }); });
      w.once('exit', () => done({ error: 'The scan could not be prepared.' })); // no effect once the answer has arrived
    }).finally(() => pending.delete(id));
    pending.set(id, run);
  }
  return run;
}

/** Reads the slices of one series and writes its block and header into the cache. Runs on the background thread. */
function build({ id, date, number, series, files }: Job): Built {
  const headFile = join(VOLUME_DIR, id + '.json'), dataFile = join(VOLUME_DIR, id + '.bin');
  const t0 = Date.now();
  // pass 1: every slice's header, to put the slices in order and learn the block's shape
  let slices = files.map(f => { const s = readSlice(readFileSync(f)), has = !!s.pixel; s.pixel = null; return { f, s, has }; }).filter(x => x.has && x.s.rows && x.s.cols && x.s.samples === 1);
  if (slices.length < MIN_SLICES) return { error: 'The image files of this series could not be read.' };
  const first = slices[0].s, rows = first.rows, cols = first.cols;
  slices = slices.filter(x => x.s.rows === rows && x.s.cols === cols);
  const oriented = slices.every(x => x.s.pos?.length === 3 && x.s.orient?.length === 6);
  let X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1], step = first.thickness ?? 1, uneven = false, tilt = 0;
  if (oriented) {
    X = unit(first.orient!.slice(0, 3)); Y = unit(first.orient!.slice(3, 6)); Z = unit(cross(X, Y));
    if (slices.some(x => Math.abs(dot(unit(x.s.orient!.slice(0, 3)), X)) < 0.9999 || Math.abs(dot(unit(x.s.orient!.slice(3, 6)), Y)) < 0.9999)) return { error: 'The slices of this series do not all lie the same way.' };
    slices.sort((a, b) => dot(a.s.pos!, Z) - dot(b.s.pos!, Z));
    // two slices at the same place (a repeat) would make a gap of zero: keep the first of each
    slices = slices.filter((x, i) => i === 0 || dot(x.s.pos!, Z) - dot(slices[i - 1].s.pos!, Z) > 1e-4);
    const gaps = slices.slice(1).map((x, i) => dot(x.s.pos!, Z) - dot(slices[i].s.pos!, Z)).sort((a, b) => a - b);
    step = gaps[gaps.length >> 1];
    uneven = gaps[0] < step * 0.95 || gaps[gaps.length - 1] > step * 1.05;
    const a = slices[0].s.pos!, b = slices[slices.length - 1].s.pos!, along = unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
    tilt = Math.round(Math.acos(Math.min(1, Math.abs(dot(along, Z)))) * 1800 / Math.PI) / 10;
  } else slices.sort((a, b) => a.s.instance - b.s.instance);
  const n = slices.length, pixel = (first.spacing?.length === 2 ? first.spacing : [1, 1]) as [number, number]; // [between rows, between columns]
  if (!(step > 0) || step > Math.max(MAX_THICK, 2 * Math.min(pixel[0], pixel[1])) * 1.5) return { error: 'The slices of this series are too far apart for 3D.' };

  // the largest block that fits: whole-number averaging factors, preferring the finest coarsest-edge, then the most voxels
  let best: { fxy: number; fz: number; edge: number; vox: number } | null = null;
  for (let fxy = 1; fxy <= 6; fxy++) for (let fz = 1; fz <= 6; fz++) {
    const vox = Math.ceil(cols / fxy) * Math.ceil(rows / fxy) * Math.ceil(n / fz);
    if (vox > MAX_VOXELS) continue;
    const edge = Math.max(pixel[0] * fxy, pixel[1] * fxy, step * fz);
    if (!best || edge < best.edge - 1e-9 || (Math.abs(edge - best.edge) < 1e-9 && vox > best.vox)) best = { fxy, fz, edge, vox };
  }
  if (!best) return { error: 'This series is too large to show in 3D.' };
  const { fxy, fz } = best, nx = Math.ceil(cols / fxy), ny = Math.ceil(rows / fxy), nz = Math.ceil(n / fz);

  // pass 2: decode each slice, turn stored numbers into real values, and add them into their block of the smaller volume
  const hu = first.modality === 'CT' && (first.rescaleType === 'HU' || (!first.rescaleType && first.intercept < 0));
  const sum = new Float32Array(nx * ny * nz), raw = new Uint16Array(rows * cols);
  for (let k = 0; k < n; k++) {
    const s = readSlice(readFileSync(slices[k].f)), px = s.pixel!;
    if (s.encapsulated) {
      if (s.ts !== '1.2.840.10008.1.2.4.70' && s.ts !== '1.2.840.10008.1.2.4.57') return { error: `These images are packed in a way this viewer cannot open yet (${s.ts}).` };
      losslessJpeg(px, raw, rows, cols);
    } else if (s.bitsAllocated === 16) { for (let i = 0; i < rows * cols; i++) raw[i] = px[2 * i] | (px[2 * i + 1] << 8); }
    else if (s.bitsAllocated === 8) { for (let i = 0; i < rows * cols; i++) raw[i] = px[i]; }
    else return { error: 'These images store their values in a way this viewer cannot open yet.' };
    const shift = 32 - s.bitsStored, mask = s.bitsStored >= 16 ? 0xffff : (1 << s.bitsStored) - 1, zo = Math.floor(k / fz) * nx * ny;
    for (let y = 0, i = 0; y < rows; y++) {
      const yo = zo + Math.floor(y / fxy) * nx;
      for (let x = 0; x < cols; x++, i++) {
        const stored = s.signed ? (raw[i] << shift) >> shift : raw[i] & mask;
        sum[yo + ((x / fxy) | 0)] += stored * s.slope + s.intercept;
      }
    }
  }
  // each block's mean (edge blocks hold fewer source values), then the range the values are stored over
  const cx = new Uint16Array(nx).map((_, i) => Math.min(fxy, cols - i * fxy)), cy = new Uint16Array(ny).map((_, i) => Math.min(fxy, rows - i * fxy)), cz = new Uint16Array(nz).map((_, i) => Math.min(fz, n - i * fz));
  let lo = Infinity, hi = -Infinity;
  for (let z = 0, i = 0; z < nz; z++) for (let y = 0; y < ny; y++) { const c = cz[z] * cy[y]; for (let x = 0; x < nx; x++, i++) { const m = sum[i] / (c * cx[x]); sum[i] = m; if (m < lo) lo = m; if (m > hi) hi = m; } }
  // Hounsfield units have a fixed scale. Other values are stored over the range that holds all but the brightest 1 in 10,000 voxels:
  // a few very bright spots (a full bladder on a PET, say) would otherwise squeeze everything else into a sliver of the scale.
  // Brighter voxels keep their true value, above 1.
  let top = hi > lo ? hi : lo + 1;
  if (!hu) {
    const fine = new Uint32Array(65536), k = 65535 / (top - lo);
    for (let i = 0; i < sum.length; i++) fine[Math.round((sum[i] - lo) * k)]++;
    let b = 0; for (let acc = 0; b < 65535; b++) { acc += fine[b]; if (acc >= 0.9999 * sum.length) break; }
    top = Math.min(top, lo + (b + 1) / k);
  }
  const range: [number, number] = hu ? [-1024, 3071] : [lo, top];
  const out = new Uint16Array(sum.length), hist = new Array<number>(256).fill(0), k16 = 65535 / (range[1] - range[0]);
  for (let i = 0; i < sum.length; i++) {
    const q = Math.max(0, Math.round((sum[i] - range[0]) * k16));
    if (q <= 65535) { out[i] = HALF[q]; hist[q >> 8]++; } else { out[i] = hu ? HALF[65535] : halfOf(q / 65535); hist[255]++; }
  }
  const head: VolumeHeader = {
    id, version: VERSION, date, number, series, modality: first.modality, study: first.study,
    dims: [nx, ny, nz], spacing: [pixel[1] * fxy, pixel[0] * fxy, step * fz], dir: [...X, ...Y, ...Z], oriented,
    range, peak: hi, unit: hu ? 'HU' : first.modality === 'PT' ? (PET_UNITS[first.units ?? ''] ?? '') : '', hist, slices: n, source: { rows, cols, pixel, step }, factors: [fxy, fxy, fz], uneven, tilt,
  };
  mkdirSync(VOLUME_DIR, { recursive: true });
  writeFileSync(dataFile, Buffer.from(out.buffer, out.byteOffset, out.byteLength));
  writeFileSync(headFile, JSON.stringify(head));
  console.log(`volume ${series || number} (${date}): ${n} slices to ${nx}×${ny}×${nz} in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  return head;
}

/** The stored block of a volume built earlier, as a file path; null when the id is not one of ours. */
export function volumeFile(id: string): string | null {
  if (!/^[0-9a-f]{16}$/.test(id)) return null;
  const f = join(VOLUME_DIR, id + '.bin');
  return existsSync(f) ? f : null;
}

if (!isMainThread && workerData?.volumeJob) {
  let out: Built;
  try { out = build(workerData.volumeJob as Job); } catch (e) { console.error(e); out = { error: 'The image files of this series could not be read.' }; }
  parentPort!.postMessage({ volumeBuilt: out });
}

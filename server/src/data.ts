// Every table and view in the vault, as it is: the list of them, and any page of any one. Nothing here knows what a table means,
// so whatever a vault holds can be looked at, whether or not a screen has been built for it. Read-only.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Vault } from './vault.ts';
import { cached } from './memo.ts';

type Row = Record<string, unknown>;
export interface DataColumn { name: string; type: string; blob: boolean }
export interface DataTable { name: string; kind: 'table' | 'view'; rows: number | null; columns: DataColumn[]; time: string | null; first: string | null; last: string | null; onScreen: boolean }
/** A cell is the value itself, or for long text `{ t: first part, n: full length }`, or for binary data `{ b: bytes }`. */
export type DataCell = string | number | null | { t: string; n: number } | { b: number };

const ident = (s: string) => '"' + s.replace(/"/g, '""') + '"';
const TIME_NAMES = ['date', 'day', 'night', 'start', 'time', 'recorded', 'sent', 'created', 'since'];
const DATED = "GLOB '[12][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]*'";
const CLIP = 160;

// which tables the other screens read, worked out from this server's own queries, so the list stays true as screens are added
const here = import.meta.dirname;
const queries = readdirSync(here).filter(f => f.endsWith('.ts') && f !== 'data.ts').map(f => readFileSync(join(here, f), 'utf8')).join('\n');
const readElsewhere = (t: string) => new RegExp(`\\b(?:FROM|JOIN)\\s+"?${t.replace(/[^\w]/g, '\\$&')}\\b`, 'i').test(queries);

function columnsOf(v: Vault, t: string): DataColumn[] {
  return (v.db.prepare(`PRAGMA table_info(${ident(t)})`).all() as { name: string; type: string }[]).map(c => ({ name: c.name, type: (c.type || '').toUpperCase(), blob: /BLOB/i.test(c.type || '') }));
}

/** Every table and view, with how many rows it has, its columns and the dates it covers. */
export function dataTables(v: Vault): DataTable[] {
  return cached(v, 'data:tables', () => {
    const master = v.db.prepare("SELECT name, type, sql FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string; type: 'table' | 'view'; sql: string | null }[];
    // a search index and the tables it keeps for itself are not data of their own
    const indexes = master.filter(m => /^CREATE VIRTUAL TABLE/i.test(m.sql ?? '')).map(m => m.name);
    const basis = new Map<string, string>();
    if (v.has('time_basis')) for (const r of v.db.prepare('SELECT table_name, local_column FROM time_basis').all() as { table_name: string; local_column: string }[]) if (!basis.has(r.table_name)) basis.set(r.table_name, r.local_column);
    // counting every row and finding the dates takes a pass over each table, so it is done once per vault build and kept in the app's cache
    type Counted = { rows: number | null; first: string | null; last: string | null };
    const kept = v.cache.prepare("SELECT value FROM meta WHERE key='data_tables'").get() as { value: string } | undefined;
    const counted: Record<string, Counted> = kept ? JSON.parse(kept.value) : {};
    const tables = master.filter(m => !indexes.some(i => m.name === i || m.name.startsWith(i + '_'))).map(m => {
      const columns = columnsOf(v, m.name);
      const names = columns.map(c => c.name);
      const time = (basis.get(m.name) && names.includes(basis.get(m.name)!) ? basis.get(m.name)! : TIME_NAMES.find(n => names.includes(n))) ?? null;
      if (!counted[m.name]) {
        const c: Counted = (counted[m.name] = { rows: null, first: null, last: null });
        try {
          c.rows = Number((v.db.prepare(`SELECT count(*) AS n FROM ${ident(m.name)}`).get() as { n: number }).n);
          if (time && c.rows) {
            const r = v.db.prepare(`SELECT min(substr(${ident(time)}, 1, 10)) AS a, max(substr(${ident(time)}, 1, 10)) AS b FROM ${ident(m.name)} WHERE ${ident(time)} ${DATED}`).get() as { a: string | null; b: string | null };
            c.first = r.a; c.last = r.b;
          }
        } catch { /* a view over a table this vault lacks: listed, with nothing to count */ }
      }
      const { rows, first, last } = counted[m.name];
      // a table counts as on a screen when a screen reads it, or reads a view built on it
      const through = master.some(o => o.type === 'view' && readElsewhere(o.name) && new RegExp(`\\b(?:FROM|JOIN)\\s+"?${m.name}\\b`, 'i').test(o.sql ?? ''));
      return { name: m.name, kind: m.type, rows, columns, time: first ? time : null, first, last, onScreen: readElsewhere(m.name) || through };
    });
    if (!kept) v.cache.prepare("INSERT OR REPLACE INTO meta VALUES ('data_tables', ?)").run(JSON.stringify(counted));
    return tables;
  });
}

const cell = (x: unknown, full: boolean): DataCell => {
  if (x == null) return null;
  if (typeof x === 'bigint') return Number.isSafeInteger(Number(x)) ? Number(x) : x.toString();   // nanosecond times are longer than a JavaScript number holds
  if (x instanceof Uint8Array) return { b: x.byteLength };
  if (typeof x === 'string' && !full && x.length > CLIP) return { t: x.slice(0, CLIP), n: x.length };
  return x as string | number;
};

/** One page of one table, in the table's own order unless a column is given to sort by. `q` keeps rows where any column contains it. */
export function dataRows(v: Vault, q: URLSearchParams): { table: DataTable; total: number; offset: number; rows: DataCell[][] } | { missing: true } {
  const table = dataTables(v).find(t => t.name === q.get('t'));
  if (!table) return { missing: true };
  const full = q.get('full') === '1';
  const limit = full ? 1 : Math.min(200, Math.max(1, Number(q.get('limit')) || 100));
  const offset = Math.max(0, Math.floor(Number(q.get('offset')) || 0));
  const sort = table.columns.find(c => c.name === q.get('sort'));
  const text = (q.get('q') ?? '').trim();
  const searchable = table.columns.filter(c => !c.blob);
  const where = text && searchable.length ? ` WHERE ${searchable.map(c => `${ident(c.name)} LIKE ?1 ESCAPE '\\'`).join(' OR ')}` : '';
  const args = where ? ['%' + text.replace(/[\\%_]/g, '\\$&') + '%'] : [];
  const total = !where ? table.rows ?? 0
    : cached(v, `data:count:${table.name}:${text}`, () => Number((v.db.prepare(`SELECT count(*) AS n FROM ${ident(table.name)}${where}`).get(...args) as { n: number }).n));
  // binary columns are measured, never sent
  const select = table.columns.map(c => (c.blob ? `length(${ident(c.name)}) AS ${ident(c.name)}` : ident(c.name))).join(', ');
  const order = sort ? ` ORDER BY ${ident(sort.name)} IS NULL, ${ident(sort.name)} ${q.get('dir') === 'desc' ? 'DESC' : 'ASC'}` : '';
  const stmt = v.db.prepare(`SELECT ${select} FROM ${ident(table.name)}${where}${order} LIMIT ${limit} OFFSET ${offset}`);
  stmt.setReadBigInts(true);
  const rows = (stmt.all(...args) as Row[]).map(r => table.columns.map(c => (c.blob ? (r[c.name] == null ? null : { b: Number(r[c.name]) }) : cell(r[c.name], full))));
  return { table, total, offset, rows };
}

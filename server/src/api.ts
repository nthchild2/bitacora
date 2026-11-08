// HTTP API over a vault. Read-only: every handler only runs SELECTs.
import type { Vault } from './vault.ts';

type Row = Record<string, any>;
type Q = URLSearchParams;
export type Handler = (v: Vault, q: Q) => unknown;

const all = (db: Vault['db'] | Vault['cache'], sql: string, ...p: any[]) => db.prepare(sql).all(...p) as Row[];
const one = (db: Vault['db'] | Vault['cache'], sql: string, ...p: any[]) => db.prepare(sql).get(...p) as Row | undefined;
const day = (s: string | null, d: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : d);

export const routes: Record<string, Handler> = {
  '/api/metrics': v => all(v.cache, 'SELECT id, label, grp AS "group", unit, kind, agg, source, decimals, first, last, n FROM metrics ORDER BY grp, label'),

  '/api/series': (v, q) => {
    const ids = (q.get('ids') ?? '').split(',').filter(Boolean).slice(0, 12);
    const from = day(q.get('from'), '0000-01-01'), to = day(q.get('to'), '9999-12-31');
    return ids.map(id => {
      const m = one(v.cache, 'SELECT id, label, grp AS "group", unit, kind, agg, source, decimals, first, last, n FROM metrics WHERE id=?', id);
      if (!m) return { id, missing: true };
      const rows = m.kind === 'points'
        ? all(v.cache, 'SELECT date, value, ref_low, ref_high, flag, source_file, raw FROM points WHERE metric=? AND date BETWEEN ? AND ? ORDER BY date', id, from, to)
            .map(r => [r.date, r.value, r.ref_low, r.ref_high, r.flag, r.source_file, r.raw])
        : all(v.cache, 'SELECT day, value, lo, hi, n FROM daily WHERE metric=? AND day BETWEEN ? AND ? ORDER BY day', id, from, to).map(r => [r.day, r.value, r.lo, r.hi, r.n]);
      return { ...m, rows };
    });
  },

  '/api/overview': v => {
    const latest = one(v.cache, "SELECT max(last) AS d FROM metrics WHERE id NOT LIKE 'lab:%'")?.d;
    const coverage = all(v.cache, 'SELECT source, min(first) AS first, max(last) AS last, count(*) AS measures, sum(n) AS points FROM metrics GROUP BY source ORDER BY min(first)');
    return {
      today: latest ?? new Date().toISOString().slice(0, 10),
      built: one(v.cache, "SELECT value FROM meta WHERE key='built'")?.value,
      profile: v.has('profile') ? all(v.db, 'SELECT detail, value, basis FROM profile') : [],
      followups: v.has('followups') ? all(v.db, 'SELECT level, title, found, gap, ask, date, source_file AS file, reported FROM followups') : [],
      coverage,
    };
  },

  '/api/spans': v => ({
    treatments: v.has('treatments') ? all(v.db, 'SELECT name, grp AS "group", kind, start, end, start_unknown, start_approx, end_approx, basis, note FROM treatments') : [],
    events: v.has('events') ? all(v.db, 'SELECT date, category, title, text, source_file AS file, reported FROM events WHERE date IS NOT NULL ORDER BY date') : [],
    conditions: v.has('conditions') ? all(v.db, 'SELECT name, since, status, reported FROM conditions') : [],
  }),

  '/api/labs': v => {
    const tests = all(v.cache, "SELECT id, label, grp AS \"group\", unit, decimals, source, first, last, n FROM metrics WHERE kind='points' ORDER BY grp, label");
    const points = all(v.cache, 'SELECT metric, date, value, ref_low, ref_high, flag, source_file, raw FROM points ORDER BY date');
    const words = v.has('results')
      ? all(v.db, "SELECT date, panel, test, value_text, ref, flag, source_file, raw FROM results WHERE value_num IS NULL AND value_text IS NOT NULL ORDER BY date")
      : [];
    return { tests, points, words };
  },

  '/api/imaging': v => ({
    studies: v.has('imaging_studies') ? all(v.db, 'SELECT id, title, date, modality, report_file, summary, has_report, rot_dir, rot_n, rot_label FROM imaging_studies ORDER BY date DESC') : [],
    series: v.has('imaging_series') ? all(v.db, 'SELECT study, idx, dir, name, what, plane, n, orig, thick FROM imaging_series ORDER BY study, idx') : [],
    extras: v.has('imaging_extras') ? all(v.db, 'SELECT study, kind, path, title, note FROM imaging_extras') : [],
    dental: v.has('dental') ? all(v.db, 'SELECT tooth, finding, treatment, kind, source_file, source_title FROM dental') : [],
    studyList: v.has('studies') ? all(v.db, 'SELECT date, type, name, result, source_file, state FROM studies ORDER BY date DESC') : [],
  }),

  '/api/doc': (v, q) => {
    const f = (q.get('file') ?? '').normalize('NFC');
    if (!f || !v.has('doc_meta')) return { missing: true };
    let meta = one(v.db, 'SELECT * FROM doc_meta WHERE file=?', f);
    if (!meta) return { missing: true, file: f };
    const orig = meta.copy_of ? one(v.db, 'SELECT * FROM doc_meta WHERE file=?', meta.copy_of) ?? meta : meta;
    const facts = all(v.db, 'SELECT date, type, text, fields, raw, verified FROM doc_facts WHERE file=? ORDER BY id', orig.file);
    const results = v.has('results')
      ? all(v.db, "SELECT date, test, value_num, value_text, unit, ref, flag, raw FROM results WHERE source_file=? OR copies LIKE ? ORDER BY id", orig.file, `%${orig.file}%`)
      : [];
    const doc = v.has('documents') ? one(v.db, 'SELECT text, text_source, pages FROM documents WHERE file=? OR file=?', orig.file, f) : undefined;
    return { ...orig, requested: f, facts, results, text: doc?.text ?? '', text_source: doc?.text_source, pages: doc?.pages };
  },
};

// HTTP API over a vault. Read-only: every handler only runs SELECTs.
import { dataRows, dataTables, notFound, sendBytes, sendFile, tablesReadIn, type Handler, type Vault } from 'vault-kit/server';
import { profile, recorded, summary } from './profile.ts';
import { medications } from './medications.ts';
import { sleep, sleepNight } from './sleep.ts';
import { heart, ecg, beats } from './heart.ts';
import { insights } from './insights.ts';
import { visit } from './visit.ts';
import { attention } from './attention.ts';
import { workouts, workout } from './workouts.ts';
import { breathNight, breathWindow } from './breath.ts';
import { activity, fitDay } from './activity.ts';
import { volumes, volume, volumeFile } from './volume.ts';
import { labPanels, stdCols } from './panels.ts';
import { tile } from './tiles.ts';
import { body } from './body.ts';
import { replay } from './replay.ts';
import { mind, appointments, claims, imported } from './mind.ts';

type Row = Record<string, any>;
// which tables the screens read, worked out from this server's own queries, so "not on any screen" stays true as screens are added
const usedBy = tablesReadIn(import.meta.dirname);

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
      name: v.has('profile_facts') ? (one(v.db, "SELECT value FROM profile_facts WHERE key = 'name'")?.value ?? null) : null,
      followups: attention(v).notes,
      coverage,
      // how much of the record is what the person said: the rows marked reported, and the tables only they fill. None means nobody
      // has told the vault anything yet, and the app offers About you
      reported: ['conditions', 'treatments', 'surgeries', 'care_team', 'profile_facts'].reduce((n, t) => n + (v.has(t) ? Number(one(v.db, `SELECT count(*) AS n FROM ${t} WHERE basis = 'reported'`)?.n ?? 0) : 0), 0)
        + ['symptoms', 'reported_lists'].reduce((n, t) => n + (v.has(t) ? Number(one(v.db, `SELECT count(*) AS n FROM ${t}`)?.n ?? 0) : 0), 0),
    };
  },

  '/api/attention': v => attention(v),

  '/api/spans': v => ({
    treatments: v.has('treatments') ? all(v.db, 'SELECT name, grp AS "group", kind, start, end, start_unknown, start_approx, end_approx, basis, note FROM treatments') : [],
    events: v.has('events') ? all(v.db, 'SELECT date, category, title, text, source_file AS file, reported FROM events WHERE date IS NOT NULL ORDER BY date') : [],
    conditions: v.has('conditions') ? all(v.db, 'SELECT name, since, status, reported FROM conditions') : [],
  }),

  '/api/labs': v => {
    const tests = all(v.cache, "SELECT id, label, grp AS \"group\", unit, decimals, source, first, last, n FROM metrics WHERE kind='points' ORDER BY grp, label");
    const points = all(v.cache, 'SELECT metric, date, value, ref_low, ref_high, flag, source_file, raw FROM points ORDER BY date');
    const words = v.has('results')
      ? all(v.db, `SELECT date, ${stdCols(v) ? 'coalesce(std_panel, panel) AS panel, coalesce(std_test, test) AS test' : 'panel, test'}, value_text, ref, flag, source_file, raw
          FROM results WHERE value_num IS NULL AND value_text IS NOT NULL ORDER BY date${stdCols(v) ? ', std_rank' : ''}`)
      : [];
    // panels the lab catalogue groups results into: markers by date, or tests in words with their dates
    return { tests, points, words, panels: labPanels(v) };
  },

  '/api/volumes': v => volumes(v),
  '/api/volume': (v, q) => volume(v, q.get('date') ?? '', q.get('number') ?? '', q.get('series') ?? ''),
  // the values of a scan volume built earlier, as raw 16-bit numbers
  '/api/volume/data': (_v, q) => { const file = volumeFile(q.get('id') ?? ''); return file ? sendFile(file, 'application/octet-stream') : notFound(); },
  // one square of the street map, only asked for when a person has switched the street map on
  '/api/tile': async (_v, q) => { const n = (k: string) => Number(q.get(k) ?? NaN), png = await tile(n('z'), n('x'), n('y')); return png ? sendBytes(png, 'image/png', 604800) : notFound(); },

  '/api/imaging': v => ({
    studies: v.has('studies') ? all(v.db, 'SELECT image_id AS id, image_title AS title, date, modality, report_file, summary, has_report, rot_dir, rot_n, rot_label FROM studies WHERE image_id IS NOT NULL ORDER BY date DESC') : [],
    series: v.has('imaging_series') ? all(v.db, 'SELECT study, idx, dir, name, what, plane, n, orig, thick FROM imaging_series ORDER BY study, idx') : [],
    extras: v.has('imaging_extras') ? all(v.db, 'SELECT study, kind, path, title, note FROM imaging_extras') : [],
    // pictures kept with the record that belong to no study: what each shows, as described when it was filed
    pictures: v.has('images') ? all(v.db, "SELECT file, origin, sent, kind, title, fields, note FROM images ORDER BY coalesce(sent, file)") : [],
    dental: v.has('dental') ? all(v.db, 'SELECT tooth, finding, treatment, kind, source_file, source_title FROM dental') : [],
    studyCount: v.has('studies') ? (one(v.db, 'SELECT count(*) AS n FROM studies')?.n ?? 0) : 0,
    // the original image files of each scan, series by series: how many, how large, and how finely spaced
    files: v.has('dicom_files') ? all(v.db, `SELECT substr(date,1,4) || '-' || substr(date,5,2) || '-' || substr(date,7,2) AS date, series, series_number AS number, max(modality) AS modality, count(*) AS n,
        min(rows) AS rows, min(cols) AS cols, min(pixel_spacing) AS pixel, min(slice_thickness) AS slice FROM dicom_files WHERE date IS NOT NULL GROUP BY date, series_number, series ORDER BY date, CAST(series_number AS INTEGER)`) : [],
  }),

  // every imaging and specialist study with its one-line result, the loose pictures that belong to no dated study, and the tests documents
  // ordered: open ones (ordered, not registered) first, then registered or cleared, each newest first
  '/api/studies': v => ({
    studies: v.has('studies') ? all(v.db, 'SELECT date, type, name, result, source_file, state FROM studies ORDER BY date DESC') : [],
    loose: v.has('imaging_extras') ? all(v.db, "SELECT kind, path, title, note FROM imaging_extras WHERE study IS NULL") : [],
    orders: v.has('orders') ? all(v.db, `SELECT test, "by", date, source_file AS file, state, registered_by AS "registeredBy", registered_on AS "registeredOn"
      FROM orders ORDER BY state = 'open' DESC, date DESC, test`) : [],
  }),

  '/api/profile': v => ({ ...profile(v), recorded: recorded(v), modules: v.has('modules') ? all(v.db, 'SELECT name, title, tables, about FROM modules ORDER BY rowid') : [] }),
  '/api/summary': v => summary(v),
  '/api/medications': v => medications(v),
  '/api/sleep': v => sleep(v),
  '/api/sleep/night': (v, q) => sleepNight(v, q.get('d') ?? ''),
  '/api/sleep/breath': (v, q) => breathNight(v, q.get('d') ?? ''),
  '/api/sleep/breath/window': (v, q) => breathWindow(v, q.get('d') ?? '', Number(q.get('t')), Number(q.get('len'))),
  '/api/heart': v => heart(v),
  '/api/body': v => body(v),
  '/api/replay': v => replay(v),
  '/api/mind': v => mind(v),
  '/api/appointments': v => appointments(v),
  '/api/claims': v => claims(v),
  '/api/imported': v => imported(v),
  '/api/ecg': (v, q) => ecg(v, Number(q.get('id'))),
  '/api/heart/beats': (v, q) => beats(v, q.get('d') ?? ''),
  '/api/insights': v => insights(v),
  '/api/visit': v => visit(v),
  '/api/workouts': v => workouts(v),
  '/api/workout': (v, q) => workout(v, q.get('id') ?? ''),
  '/api/activity': v => activity(v),
  '/api/activity/fit-day': (v, q) => fitDay(v, q.get('d') ?? ''),
  '/api/data': v => dataTables(v, { usedBy }),
  '/api/data/rows': (v, q) => dataRows(v, q, { usedBy }),

  '/api/sources': v => {
    if (!v.has('sources')) return [];
    const metrics = all(v.cache, 'SELECT id FROM metrics').map(r => r.id as string);
    const archives = new Map(v.has('archives') ? all(v.db, 'SELECT collection, files, bytes, verified FROM archives').map(a => [a.collection, a]) : []);
    const parts = v.has('source_parts') ? all(v.db, 'SELECT * FROM source_parts') : [];
    return all(v.db, 'SELECT * FROM sources').map(s => {
      const prefixes = String(s.feeds ?? '').split(',').filter(Boolean);
      const a = s.archive ? archives.get(s.archive) : undefined;
      return { ...s, measures: metrics.filter(id => prefixes.some(p => id.startsWith(p))).length,
        archive: a ? { collection: a.collection, files: a.files, bytes: a.bytes, verified: a.verified } : null,
        parts: parts.filter(p => p.source_id === s.id).map(({ source_id: _, ...rest }) => rest) };
    });
  },

  // what the person wrote or told, kept as text files in the vault
  // the reported history set beside what documents and devices show, topic by topic
  '/api/history-check': v => (v.has('history_check') ? all(v.db, 'SELECT topic, history, record, kind FROM history_check ORDER BY position') : []),
  '/api/notes': v => (v.has('notes') ? all(v.db, 'SELECT file, text FROM notes').map(n => ({ file: n.file, chars: (n.text ?? '').length, text: n.text })) : []),

  // about the vault itself: how each kind of time is known, and what was left out of the record on purpose
  '/api/vault': v => {
    const by = new Map<string, { basis: string; note: string; tables: string[] }>();
    if (v.has('time_basis')) for (const r of all(v.db, 'SELECT DISTINCT table_name, basis, note FROM time_basis ORDER BY table_name')) {
      const k = `${r.basis}|${r.note}`, g = by.get(k) ?? by.set(k, { basis: r.basis, note: r.note, tables: [] }).get(k)!;
      if (!g.tables.includes(r.table_name)) g.tables.push(r.table_name);
    }
    return {
      times: [...by.values()],
      notes: v.has('vault_notes') ? all(v.db, 'SELECT kind, text FROM vault_notes') : [],
      files: { archive: v.has('archive_files') ? (one(v.db, 'SELECT count(*) AS n FROM archive_files')?.n ?? 0) : 0, cpap: v.has('cpap_files') ? (one(v.db, 'SELECT count(*) AS n FROM cpap_files')?.n ?? 0) : 0, dicom: v.has('dicom_files') ? (one(v.db, 'SELECT count(*) AS n FROM dicom_files')?.n ?? 0) : 0 },
    };
  },

  '/api/documents': (v, q) => {
    // what a hand edit to the record says differently from an entry confirmed from a document: listed, never picked between
    const settle = v.has('confirmed_conflicts')
      ? all(v.db, 'SELECT kind, topic, on_file AS "onFile", document, source_file AS file FROM confirmed_conflicts ORDER BY source_file, kind, topic')
      : [];
    if (!v.has('doc_meta')) return { docs: [], hits: null, settle };
    const docs = all(v.db, `SELECT m.file, m.kind, m.date, m.issuer, m.author, m.title, m.claim, m.extract, m.facts,
        (SELECT count(*) FROM doc_meta c WHERE c.copy_of = m.file) AS copies
      FROM doc_meta m WHERE m.copy_of IS NULL ORDER BY coalesce(m.date, '0000') DESC`);
    const term = (q.get('q') ?? '').trim();
    let hits: Row[] | null = null;
    if (term && v.has('search')) {
      // match every word as a prefix; quotes keep user input from being read as search syntax
      const fts = term.split(/\s+/).filter(Boolean).map(w => `"${w.replace(/"/g, '""')}"*`).join(' ');
      const copyOf = new Map(all(v.db, 'SELECT file, copy_of FROM doc_meta WHERE copy_of IS NOT NULL').map(r => [r.file, r.copy_of]));
      const seen = new Map<string, string>();
      try {
        for (const r of all(v.db, `SELECT ref, snippet(search, 4, '[[', ']]', '…', 14) AS snip FROM search
            WHERE search MATCH ? AND source IN ('document', 'document fact') ORDER BY rank LIMIT 400`, fts)) {
          const f = copyOf.get(r.ref) ?? r.ref;
          if (!seen.has(f)) seen.set(f, r.snip);
        }
      } catch { /* malformed query: no hits */ }
      hits = [...seen].map(([file, snippet]) => ({ file, snippet }));
    }
    return { docs, hits, settle };
  },

  '/api/timeline': v => {
    const items: Row[] = [];
    const used = new Set<string>();
    if (v.has('events')) for (const e of all(v.db, 'SELECT date, category, title, text, source_file, reported FROM events WHERE date IS NOT NULL')) {
      items.push({ date: e.date, kind: e.category, title: e.title, text: e.text, file: e.source_file, reported: e.reported });
      if (e.source_file) used.add(e.source_file);
    }
    if (v.has('lab_reports')) for (const r of all(v.db, 'SELECT date, report, results, flagged, panels FROM lab_reports WHERE date IS NOT NULL')) {
      items.push({ date: r.date, kind: 'lab', title: r.panels ? `Lab results: ${String(r.panels).split(',').join(', ')}` : 'Lab results',
        text: `${r.results} result${r.results === 1 ? '' : 's'}${r.flagged ? `, ${r.flagged} outside the printed range` : ''}`, file: r.report, reported: 0 });
      if (r.report) used.add(r.report);
    }
    // a course that ends at the latest data is still going, not stopped
    const latest = one(v.cache, "SELECT max(last) AS d FROM metrics WHERE id NOT LIKE 'lab:%'")?.d ?? '9999';
    const recent = new Date(Date.parse(latest) - 7 * 864e5).toISOString().slice(0, 10);
    // a medication change already written up as an event isn't listed a second time
    const firstWord = (x: string) => (x.toLowerCase().match(/[a-záéíóúñ]+/) ?? [''])[0];
    const told = new Set(items.filter(i => i.kind === 'treatment').map(i => `${i.date}|${firstWord(i.title)}`));
    if (v.has('treatments')) for (const t of all(v.db, "SELECT name, grp, kind, start, end, start_approx, end_approx, basis FROM treatments WHERE start IS NOT NULL")) {
      const rep = t.basis === 'reported' ? 1 : 0;
      if (told.has(`${t.start}|${firstWord(t.name)}`) && t.kind === 'point') continue;
      if (t.kind === 'point') items.push({ date: t.start, kind: 'medication', title: t.name, text: t.grp, reported: rep });
      else {
        if (!told.has(`${t.start}|${firstWord(t.name)}`)) items.push({ date: t.start, kind: 'medication', title: `Started ${t.name}`, text: `${t.grp}${t.start_approx ? ' · date approximate' : ''}`, reported: rep });
        if (t.end && t.end < recent && !told.has(`${t.end}|${firstWord(t.name)}`)) items.push({ date: t.end, kind: 'medication', title: `Stopped ${t.name}`, text: `${t.grp}${t.end_approx ? ' · date approximate' : ''}`, reported: rep });
      }
    }
    if (v.has('doc_meta')) for (const d of all(v.db, "SELECT file, kind, date, title, issuer FROM doc_meta WHERE copy_of IS NULL AND date IS NOT NULL AND kind NOT IN ('blank form')")) {
      if (used.has(d.file)) continue;
      items.push({ date: d.date, kind: /invoice|insur/i.test(d.kind) ? 'paperwork' : /lab/i.test(d.kind) ? 'lab' : 'document', title: d.title ?? d.kind, text: d.issuer, file: d.file, reported: 0 });
    }
    items.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    return items;
  },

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

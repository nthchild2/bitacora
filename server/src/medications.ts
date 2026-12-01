// Medicines and other treatment: every course with its dates, the equipment in use, effects the person reported, and medicines named in documents.
import type { Vault } from 'vault-kit/server';
import { runningSince } from './profile.ts';

type Row = Record<string, any>;
const all = (db: Vault['db'], sql: string, ...p: any[]) => db.prepare(sql).all(...p) as Row[];
const basisOf = (b: string | null) => (b === 'reported' ? 'reported' : b === 'device' ? 'device' : 'documented');

export function medications(v: Vault) {
  const { latest, recent } = runningSince(v);
  // a course's dose and how often, from a document added to the record; a vault built before they were kept has neither column
  const cols = v.has('treatments') ? new Set(all(v.db, 'PRAGMA table_info(treatments)').map(c => c.name as string)) : new Set<string>();
  const col = (c: string) => (cols.has(c) ? c : `NULL AS ${c}`);
  const treatments = !v.has('treatments') ? [] : all(v.db, `SELECT name, grp, kind, start, end, start_unknown, start_approx, end_approx, basis, note, ${col('dose')}, ${col('how_often')} FROM treatments ORDER BY rowid`).map(r => ({
    name: r.name, group: r.grp, kind: r.kind, start: r.start, end: r.end, startUnknown: !!r.start_unknown, startApprox: !!r.start_approx, endApprox: !!r.end_approx,
    basis: basisOf(r.basis), note: r.note, current: r.kind === 'span' && (!!r.start || !!r.start_unknown) && (!r.end || r.end >= recent),   // a course with no start is one taken now, since nobody knows when
    dose: r.dose ?? null, howOften: r.how_often ?? null,
  }));

  const equipment = [
    ...(v.has('sources') ? all(v.db, "SELECT name, detail, first, last, items, unit FROM sources WHERE kind = 'Device memory card'").map(r => ({ ...r, detail: r.detail || null, basis: 'device' })) : []),
    ...(v.has('profile_devices') ? all(v.db, 'SELECT name, detail, basis FROM profile_devices').map(r => ({ name: r.name, detail: r.detail, basis: basisOf(r.basis) })) : []),
  ];

  const fx = v.has('treatment_effects') ? all(v.db, 'SELECT treatment, area, area_order, effect, note FROM treatment_effects ORDER BY treatment_order, area_order') : [];
  const areas = [...new Map(fx.slice().sort((a, b) => a.area_order - b.area_order).map(r => [r.area, 1])).keys()];
  const rows = new Map<string, { treatment: string; cells: Record<string, { effect: string; note: string | null }> }>();
  for (const r of fx) {
    if (!rows.has(r.treatment)) rows.set(r.treatment, { treatment: r.treatment, cells: {} });
    rows.get(r.treatment)!.cells[r.area] = { effect: r.effect, note: r.note };
  }

  // medicines a document names: a hand extract's fields are drug and frequency, a document added to the record has name and how_often.
  // A line the person left out when adding a document was read but is no fact of the record, and is not listed
  const documents = !v.has('doc_medications') ? [] : all(v.db, 'SELECT date, text, fields, document, author, file FROM doc_medications ORDER BY date DESC').flatMap(r => {
    let f: Row = {};
    try { f = JSON.parse(r.fields || '{}'); } catch { /* keep the plain text */ }
    if (f.left_out === true) return [];
    return [{ date: r.date, drug: f.drug ?? f.name ?? r.text, dose: f.dose ?? null, route: f.route ?? null, frequency: f.frequency ?? f.how_often ?? null, duration: f.duration ?? null, status: f.status ?? null, document: r.document, author: r.author, file: r.file }];
  });

  // what was bought, from invoices and order emails: evidence of buying, not of taking
  const purchases = !v.has('purchases') ? [] : all(v.db, 'SELECT date, item, quantity, seller, basis, source_file, note FROM purchases ORDER BY date DESC').map(r => ({ date: r.date, item: r.item, quantity: r.quantity, seller: r.seller, basis: r.basis, file: r.source_file, note: r.note }));

  return { today: latest, treatments, equipment, effects: { areas, rows: [...rows.values()] }, documents, purchases };
}

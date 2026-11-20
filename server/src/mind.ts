// Mind: what the record holds about mental health, set on one time line. Courses of psychiatric medicine, sessions and visits with
// mental-health clinicians, counts of health searches (a measure of worry, never of symptoms), the quiet stretch of each night worked out
// from device activity, what the person wrote at the time, and what an insurer put on record. Every part is optional: a vault without a
// table simply has nothing in that part.
import { cached, type Vault } from 'vault-kit/server';
import { runningSince } from './profile.ts';

type Row = Record<string, any>;
const all = (db: Vault['db'], sql: string, ...p: any[]) => db.prepare(sql).all(...p) as Row[];
const MIND = /psiqu|psic[oó]l|psych|terap|therap|mental/i, PSYCHIATRY = /psiqu|psychiat/i;
const median = (a: number[]) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
/** How sure a contact is, in three steps the chart can draw: it took place, it was planned with no sign of how it ended, or it was cancelled. */
const sure = (status: string) => (/cancel/i.test(status) ? 'cancelled' : /completed|took place/i.test(status) ? 'held' : /moved/i.test(status) ? 'moved' : 'planned');

export function mind(v: Vault) {
  return cached(v, 'mind', () => {
    const { latest, recent } = runningSince(v);
    const courses = !v.has('treatments') ? [] : all(v.db, "SELECT name, kind, start, end, start_approx, end_approx, basis, note FROM treatments WHERE grp LIKE 'Psych%' AND start IS NOT NULL ORDER BY start, rowid").map(r => ({
      name: r.name as string, kind: r.kind as string, start: r.start as string, end: (r.end as string | null) ?? null, startApprox: !!r.start_approx, endApprox: !!r.end_approx,
      basis: r.basis === 'reported' ? 'reported' : 'documented', note: (r.note as string | null) ?? null, current: r.kind === 'span' && (!r.end || r.end >= recent),
    }));

    // every dated contact with a mental-health clinician, from whichever list holds it
    const contacts: { date: string; who: string; kind: string; status: string; sure: string; source: string }[] = [];
    if (v.has('appointments')) for (const r of all(v.db, "SELECT date, who, specialty, service, status FROM appointments WHERE source = 'doctoralia' ORDER BY date"))
      if (MIND.test(`${r.specialty ?? ''} ${r.service ?? ''}`)) contacts.push({ date: r.date, who: r.who, kind: PSYCHIATRY.test(`${r.specialty ?? ''} ${r.service ?? ''}`) ? 'Psychiatry' : 'Psychology and therapy', status: r.status, sure: sure(r.status), source: 'Doctoralia' });
    if (v.has('appointments')) for (const r of all(v.db, "SELECT date, who, kind, status, basis FROM appointments WHERE source = 'record' ORDER BY date"))
      if (MIND.test(`${r.who ?? ''} ${r.kind ?? ''}`)) contacts.push({ date: r.date, who: r.who, kind: PSYCHIATRY.test(`${r.who} ${r.kind}`) ? 'Psychiatry' : 'Psychology and therapy', status: r.status, sure: sure(r.status), source: r.basis });
    const seen = new Set(contacts.map(c => `${c.date}|${c.who.toLowerCase()}`));
    if (v.has('appointments')) for (const r of all(v.db, "SELECT who AS clinician, date FROM appointments WHERE source = 'sessions' ORDER BY date"))
      if (!seen.has(`${r.date}|${String(r.clinician).toLowerCase()}`)) contacts.push({ date: r.date, who: r.clinician, kind: 'Psychology and therapy', status: 'took place', sure: 'held', source: 'Session dates' });
    contacts.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    const by = new Map<string, { who: string; kind: string; first: string; last: string; held: number; planned: number; cancelled: number; moved: number }>();
    for (const c of contacts) {
      const k = c.who.replace(/^(dr|dra|lic)\.?\s+/i, '').toLowerCase();
      const o = by.get(k) ?? { who: c.who, kind: c.kind, first: c.date, last: c.date, held: 0, planned: 0, cancelled: 0, moved: 0 };
      o.last = c.date; (o as any)[c.sure]++; by.set(k, o);
    }

    const months = !v.has('worry_monthly') ? [] : all(v.db, 'SELECT month, all_searches AS total, health_searches AS health, health_share AS share, naming_serious_illness AS serious, health_searches_at_night AS night FROM worry_monthly ORDER BY month');
    const runs = !v.has('worry_episodes') ? [] : all(v.db, 'SELECT start, last, days, health_searches AS searches, peak_day AS peak, peak_day_searches AS peakN, themes, illnesses_named AS illnesses, medicines, example_searches AS examples FROM worry_episodes ORDER BY start DESC');
    // each query names its table in full, so the data browser can tell which tables a screen reads
    const themes = !v.has('worry_themes') ? [] : all(v.db, 'SELECT substr(month, 1, 4) AS year, theme AS name, sum(searches) AS n FROM worry_themes GROUP BY 1, 2');
    const illnesses = !v.has('worry_illnesses') ? [] : all(v.db, 'SELECT substr(month, 1, 4) AS year, illness_named AS name, sum(searches) AS n FROM worry_illnesses GROUP BY 1, 2');
    const medicineYears = !v.has('worry_medicine_searches') ? [] : all(v.db, 'SELECT substr(month, 1, 4) AS year, medicine AS name, sum(searches) AS n FROM worry_medicine_searches GROUP BY 1, 2');
    const medicines = !v.has('worry_medicines') ? [] : all(v.db, `SELECT medicine, searches, first_search AS first, last_search AS last, months_with_searches AS months, busiest_month AS busiest,
      record_treatment AS record FROM worry_medicines ORDER BY searches DESC`);
    // activity online by hour of the day, a year at a time: strong is something the person did (a search, a visit), weak is something that only shows they were there
    const hours = !v.has('online_hourly') ? [] : all(v.db, 'SELECT substr(month, 1, 4) AS year, CAST(hour AS INTEGER) AS hour, sum(strong) AS strong, sum(weak) AS weak FROM online_hourly GROUP BY 1, 2 ORDER BY 1, 2');

    const nights = !v.has('online_monthly') ? [] : all(v.db, `SELECT month, nights, good_nights AS good, median_last_active AS last, median_first_active AS first, median_quiet_hours AS quiet,
      share_last_after_2am AS late, share_quiet_under_6h AS short FROM online_monthly WHERE median_last_active IS NOT NULL AND median_first_active IS NOT NULL ORDER BY month`);
    const devices = new Map<string, { onset: number[]; wake: number[]; first: string; last: string }>();
    if (v.has('online_vs_measured')) for (const r of all(v.db, "SELECT night, device, onset_minus_last_active AS onset, first_active_minus_wake AS wake FROM online_vs_measured WHERE quality = 'good' ORDER BY night")) {
      const d = devices.get(r.device) ?? { onset: [] as number[], wake: [] as number[], first: r.night as string, last: r.night as string };
      if (r.onset != null) d.onset.push(r.onset); if (r.wake != null) d.wake.push(r.wake); d.last = r.night; devices.set(r.device, d);
    }
    const measured = [...devices].map(([device, d]) => ({ device, nights: Math.max(d.onset.length, d.wake.length), first: d.first, last: d.last, onset: median(d.onset), wake: median(d.wake) }));

    const words = !v.has('own_words') ? [] : all(v.db, 'SELECT date, period, text, source FROM own_words ORDER BY date DESC');
    // what an insurer excluded from cover, each with the first and latest letter that states it
    const excl = new Map<string, { what: string; text: string; first: string; last: string; file: string; letters: number }>();
    if (v.has('doc_facts')) for (const r of all(v.db, "SELECT date, text, file, json_extract(fields, '$.excluded') AS what FROM doc_facts WHERE json_extract(fields, '$.excluded') IS NOT NULL ORDER BY date")) {
      const o = excl.get(r.what) ?? { what: r.what, text: r.text, first: r.date, last: r.date, file: r.file, letters: 0 };
      o.last = r.date; o.file = r.file; o.letters++; excl.set(r.what, o);
    }
    return { today: latest, courses, contacts, clinicians: [...by.values()].sort((a, b) => (a.last < b.last ? 1 : -1)), months, runs, themes, illnesses, medicineYears, medicines, hours, nights, measured, words, excluded: [...excl.values()] };
  });
}

/** Every appointment on record, from the booking site and from calendar, email, messages and maps, with how sure each one is. */
export function appointments(v: Vault) {
  const out: Row[] = [];
  if (v.has('appointments')) for (const r of all(v.db, "SELECT date, time, who, kind, specialty, place, online, service, status, basis, source FROM appointments ORDER BY source = 'record', rowid"))
    out.push(r.source === 'doctoralia'
      ? { date: r.date, time: r.time, who: r.who, what: [r.specialty, r.service].filter(Boolean).join(' · ') || null, place: r.online ? 'Online' : r.place, status: r.status, basis: r.basis, source: 'Doctoralia' }
      : { date: r.date, time: r.time, who: r.who, what: r.kind, place: r.place, status: r.status, basis: r.basis, source: r.source === 'sessions' ? 'Session dates' : 'Calendar, email and maps' });
  return out.sort((a, b) => (`${a.date} ${a.time ?? ''}` < `${b.date} ${b.time ?? ''}` ? 1 : -1));
}

/** What was claimed from an insurer: each folio with what was sent, what was asked for, and how every line was settled. */
export function claims(v: Vault) {
  if (!v.has('insurance_claims')) return [];
  const lines = v.has('insurance_claim_lines') ? all(v.db, 'SELECT folio, invoice_ending, insurer_category, outcome, insurer_note, invoice_date, invoice_title, invoice_file FROM insurance_claim_lines ORDER BY rowid') : [];
  const parse = (s: string | null) => { try { return s ? JSON.parse(s) : []; } catch { return []; } };
  return all(v.db, 'SELECT folio, kind, received, issued, diagnosis, hospital, procedure, treating_doctor, not_authorised, submissions, information_requests FROM insurance_claims ORDER BY coalesce(issued, received) DESC').map(c => ({
    folio: c.folio, kind: c.kind, received: c.received, issued: c.issued, diagnosis: c.diagnosis, hospital: c.hospital, procedure: c.procedure, doctor: c.treating_doctor, notAuthorised: c.not_authorised,
    submissions: (parse(c.submissions) as Row[]).map(s => ({ date: s.submitted ?? null, documents: (s.documents ?? []).length })), requests: parse(c.information_requests) as { date: string | null; reason: string | null }[],
    lines: lines.filter(l => l.folio === c.folio).map(l => ({ invoice: l.invoice_ending, category: l.insurer_category, outcome: l.outcome, note: l.insurer_note, date: l.invoice_date, title: l.invoice_title, file: l.invoice_file })),
  }));
}

/** What was brought in from another collection: each item with what was done with it, where it disagrees with the record, and what was corrected. */
export function imported(v: Vault) {
  return {
    items: v.has('import_items') ? all(v.db, 'SELECT id, category, date, title, certainty, status, placed, note FROM import_items ORDER BY category, date') : [],
    conflicts: v.has('record_conflicts') ? all(v.db, 'SELECT * FROM record_conflicts ORDER BY position').map(r => ({ topic: r.topic, record: r.record, imported: r.imported, left: r.left_as, settled: r.settled ?? null })) : [],
    corrections: v.has('record_corrections') ? all(v.db, 'SELECT topic, was, now, basis FROM record_corrections') : [],
  };
}

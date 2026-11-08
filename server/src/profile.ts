// The "About you" page: stored facts from the vault's profile, plus facts the app calculates from whatever data a vault has.
// Nothing here is specific to one person; any vault with the same tables gets the same page.
import type { Vault } from './vault.ts';

type Row = Record<string, any>;
export type Basis = 'documented' | 'device' | 'reported' | 'calculated' | 'generated';
export interface Fact { key: string; label: string; section: string; value: string; detail?: string | null; basis: Basis; source?: string | null; source_file?: string | null; as_of?: string | null }

// Known fact keys: how to label them and where they go. Unknown keys still show, under "Other".
const KEYS: Record<string, { label: string; section: string; format?: (v: string) => string }> = {
  name: { label: 'Name', section: 'identity' },
  birth_date: { label: 'Date of birth', section: 'identity' },
  sex: { label: 'Sex', section: 'identity' },
  location: { label: 'Lives in', section: 'identity' },
  altitude_m: { label: 'Altitude', section: 'identity', format: v => `${Number(v).toLocaleString('en-US')} m` },
  height_cm: { label: 'Height', section: 'basics', format: v => `${v} cm` },
  blood_type: { label: 'Blood type', section: 'basics' },
  drug_allergies: { label: 'Drug allergies', section: 'background' },
  other_allergies: { label: 'Other allergies', section: 'background' },
  surgeries: { label: 'Past surgery', section: 'background' },
  tobacco: { label: 'Tobacco', section: 'background' },
  alcohol: { label: 'Alcohol', section: 'background' },
  family_history: { label: 'Family history', section: 'background' },
};

const all = (db: Vault['db'] | Vault['cache'], sql: string, ...p: any[]) => db.prepare(sql).all(...p) as Row[];
const one = (db: Vault['db'] | Vault['cache'], sql: string, ...p: any[]) => db.prepare(sql).get(...p) as Row | undefined;
const today = () => new Date().toISOString().slice(0, 10);
const ageOn = (birth: string, on: string) => { const b = new Date(birth), d = new Date(on); let a = d.getUTCFullYear() - b.getUTCFullYear(); if (d.getUTCMonth() < b.getUTCMonth() || (d.getUTCMonth() === b.getUTCMonth() && d.getUTCDate() < b.getUTCDate())) a--; return a; };
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmtDate = (d: string) => `${+d.slice(8, 10)} ${MON[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}`;

export function profile(v: Vault) {
  const stored: Row[] = v.has('profile_facts') ? all(v.db, 'SELECT * FROM profile_facts') : [];
  const by = new Map(stored.map(f => [f.key, f]));
  const facts: Fact[] = stored.map(f => {
    const k = KEYS[f.key];
    return { key: f.key, label: f.label ?? k?.label ?? f.key.replace(/_/g, ' ').replace(/^./, (c: string) => c.toUpperCase()), section: f.section ?? k?.section ?? 'other',
      value: k?.format ? k.format(f.value) : f.value, detail: f.note, basis: f.basis, source: f.source, source_file: f.source_file, as_of: f.as_of };
  });
  const put = (f: Fact) => { const i = facts.findIndex(x => x.key === f.key); if (i >= 0) facts[i] = f; else facts.push(f); };

  // calculated: age
  const birth = by.get('birth_date')?.value;
  if (birth && /^\d{4}-\d{2}-\d{2}$/.test(birth)) {
    const bd = facts.find(f => f.key === 'birth_date'); if (bd) bd.value = fmtDate(birth);
    put({ key: 'age', label: 'Age', section: 'basics', value: String(ageOn(birth, today())), basis: 'calculated', source: 'From your date of birth.' });
  }
  // measured: latest height and weight from device data, and BMI from the two
  const latest = (id: string) => one(v.cache, 'SELECT day, value FROM daily WHERE metric=? ORDER BY day DESC LIMIT 1', id);
  const meta = (id: string) => one(v.cache, 'SELECT source FROM metrics WHERE id=?', id);
  const h = latest('apple:Height'), w = latest('apple:BodyMass');
  let heightCm = h ? h.value : by.get('height_cm') ? Number(by.get('height_cm')!.value) : null;
  if (h) put({ key: 'height_cm', label: 'Height', section: 'basics', value: `${Math.round(h.value)} cm`, detail: fmtDate(h.day), basis: 'device', source: `${meta('apple:Height')?.source ?? 'Device data'}, latest reading.` });
  if (w) {
    put({ key: 'weight', label: 'Weight', section: 'basics', value: `${w.value.toFixed(1)} kg`, detail: fmtDate(w.day), basis: 'device', source: `${meta('apple:BodyMass')?.source ?? 'Device data'}, latest reading.` });
    if (heightCm) put({ key: 'bmi', label: 'Body mass index', section: 'basics', value: (w.value / (heightCm / 100) ** 2).toFixed(1), detail: fmtDate(w.day), basis: 'calculated', source: `From your latest weight and a height of ${Math.round(heightCm)} cm.` });
  }
  const conditions = v.has('conditions') ? (one(v.db, 'SELECT count(*) AS n FROM conditions')?.n ?? 0) : 0;

  // surgeries and procedures, newest first; undated ones last
  const surgeries = v.has('surgeries') ? all(v.db, 'SELECT name, date, date_note, detail, by, "where", basis, source, source_file FROM surgeries ORDER BY date IS NULL, date DESC') : [];
  return { facts, surgeries, careTeam: careTeam(v), otherClinicians: otherClinicians(v), devices: devices(v), conditions };
}

/** Each care-team entry gets counts and dates from every source that mentions it. */
function careTeam(v: Vault) {
  if (!v.has('care_team')) return [];
  return all(v.db, 'SELECT * FROM care_team').map(c => {
    const terms: string[] = JSON.parse(c.match || '[]');
    const like = (col: string) => terms.length ? '(' + terms.map(() => `${col} LIKE ?`).join(' OR ') + ')' : '0';
    const args = terms.map(x => `%${x}%`);
    // an appointment is any date with evidence of contact: a visit, a paid session, or a document they wrote or issued.
    // Counting dates, not records, means one appointment seen in two sources counts once.
    const appts = new Set<string>(), mentions: string[] = [];
    if (v.has('events')) for (const e of all(v.db, `SELECT date, category FROM events WHERE date IS NOT NULL AND ${like("coalesce(title,'') || ' ' || coalesce(text,'')")}`, ...args)) {
      if (e.category === 'visit') appts.add(e.date); else mentions.push(e.date);
    }
    if (v.has('doc_meta')) for (const d of all(v.db, `SELECT date FROM doc_meta WHERE copy_of IS NULL AND date IS NOT NULL AND ${like("coalesce(author,'') || ' ' || coalesce(issuer,'')")}`, ...args)) appts.add(d.date);
    if (v.has('therapy_payments')) for (const r of all(v.db, `SELECT sent FROM therapy_payments WHERE ${like('chat')}`, ...args)) appts.add(String(r.sent).slice(0, 10));
    const dates = [...appts].sort(), any = [...dates, ...mentions].sort();
    return { name: c.name, role: c.role, organization: !!c.organization, note: c.note, basis: c.basis, source: c.source,
      appointments: dates.length, first: dates[0] ?? any[0] ?? null, last: dates[dates.length - 1] ?? any[any.length - 1] ?? null, lastAppointment: dates[dates.length - 1] ?? null };
  }).sort((a, b) => (b.last ?? '').localeCompare(a.last ?? ''));
}

/** Clinicians named in documents who aren't on the care team: radiologists, sonographers and so on. */
function otherClinicians(v: Vault) {
  if (!v.has('doc_meta')) return [];
  const team = v.has('care_team') ? all(v.db, 'SELECT match FROM care_team').flatMap(r => JSON.parse(r.match || '[]') as string[]).map(s => s.toLowerCase()) : [];
  const out = new Map<string, { name: string; role: string | null; documents: number; first: string | null; last: string | null }>();
  for (const d of all(v.db, "SELECT author, date FROM doc_meta WHERE copy_of IS NULL AND author IS NOT NULL")) {
    for (const part of String(d.author).split(/\s+and\s+(?=Dr\.)/)) {
      if (!/^Dr\.?\s/i.test(part.trim())) continue;
      if (team.some(t => part.toLowerCase().includes(t))) continue;
      const t = part.trim(), m = t.match(/^(.*?),\s*(.+)$/) ?? t.match(/^(.*?)\s*\((.+)\)$/);
      const name = (m ? m[1] : part).trim(), role = m ? m[2].trim().replace(/^./, c => c.toUpperCase()) : null;
      const o = out.get(name) ?? { name, role, documents: 0, first: null, last: null };
      o.documents++; if (!o.role && role) o.role = role;
      if (d.date) { if (!o.first || d.date < o.first) o.first = d.date; if (!o.last || d.date > o.last) o.last = d.date; }
      out.set(name, o);
    }
  }
  return [...out.values()].sort((a, b) => (b.last ?? '').localeCompare(a.last ?? ''));
}

/** Devices and apps, from the data they produced, plus any the profile lists that leave no data of their own. */
function devices(v: Vault) {
  const out: { name: string; detail: string | null; first: string | null; last: string | null; basis: Basis; source: string; records?: number; unit?: string }[] = [];
  if (v.has('records')) {
    const rows = all(v.db, "SELECT device, source, count(*) AS n, substr(min(start),1,10) AS a, substr(max(start),1,10) AS b FROM records GROUP BY device, source");
    const dev = new Map<string, { n: number; a: string; b: string; models: Set<string> }>();
    const apps = new Map<string, { n: number; a: string; b: string }>();
    for (const r of rows) {
      if (r.device) {
        const [, family, model] = String(r.device).match(/^(Apple Watch|iPhone|iPad|AirPods(?: Pro| Max)?)\s*(.*)$/) ?? [null, r.device, ''];
        const d = dev.get(family) ?? { n: 0, a: r.a, b: r.b, models: new Set<string>() };
        d.n += r.n; d.a = r.a < d.a ? r.a : d.a; d.b = r.b > d.b ? r.b : d.b; if (model) d.models.add(model.replace(String(family).split(' ').pop()!, '').trim() || model);
        dev.set(family, d);
      } else if (!/’s |'s /.test(String(r.source)) && r.n >= 50) {
        const x = apps.get(r.source) ?? { n: 0, a: r.a, b: r.b };
        x.n += r.n; x.a = r.a < x.a ? r.a : x.a; x.b = r.b > x.b ? r.b : x.b; apps.set(r.source, x);
      }
    }
    for (const [name, d] of [...dev].filter(([, d]) => d.n >= 20).sort((a, b) => b[1].n - a[1].n))
      out.push({ name, detail: d.models.size ? `Models ${[...d.models].join(', ')}` : null, first: d.a, last: d.b, basis: 'device', source: 'Apple Health', records: d.n });
    for (const [name, x] of [...apps].sort((a, b) => b[1].n - a[1].n))
      out.push({ name: name === 'Health' ? 'Entered by hand in Health' : name, detail: name === 'Health' ? 'Values typed into the Health app' : 'App writing to Apple Health', first: x.a, last: x.b, basis: 'device', source: 'Apple Health', records: x.n });
  }
  if (v.has('cpap_sessions')) {
    const s = one(v.db, "SELECT min(night) AS a, max(night) AS b, count(DISTINCT night) AS n FROM cpap_sessions");
    const id = v.has('cpap_files') ? one(v.db, "SELECT text AS content FROM cpap_files WHERE kind='identification'") : undefined;
    const model = id?.content ? (String(id.content).match(/#PNA\s+(\S+)/)?.[1] ?? '').replace(/_/g, ' ') : '';
    if (s?.n) out.push({ name: model ? `ResMed ${model}` : 'CPAP machine', detail: 'CPAP machine', first: s.a, last: s.b, basis: 'device', source: 'CPAP memory card', records: s.n, unit: 'nights' });
  }
  if (v.has('profile_devices')) for (const d of all(v.db, 'SELECT * FROM profile_devices')) out.push({ name: d.name, detail: d.detail, first: null, last: null, basis: d.basis, source: d.source });
  return out;
}

/** The patient summary: conditions with the evidence linked to each, and the medicines being taken now. */
export function summary(v: Vault) {
  const latest = one(v.cache, "SELECT max(last) AS d FROM metrics WHERE id NOT LIKE 'lab:%'")?.d ?? today();
  const recent = new Date(Date.parse(latest) - 7 * 864e5).toISOString().slice(0, 10);
  const known = new Map(all(v.cache, 'SELECT id, label, unit, kind FROM metrics').map(m => [m.id, m]));
  const conditions = !v.has('conditions') ? [] : all(v.db, 'SELECT * FROM conditions').map(c => {
    const terms: string[] = JSON.parse(c.match || '[]');
    const like = (col: string) => terms.length ? '(' + terms.map(() => `${col} LIKE ?`).join(' OR ') + ')' : '0';
    const args = terms.map(x => `%${x}%`);
    const events = v.has('events') ? all(v.db, `SELECT date, category, title, source_file AS file FROM events WHERE date IS NOT NULL AND ${like("coalesce(title,'') || ' ' || coalesce(text,'')")} ORDER BY date DESC`, ...args) : [];
    const docs = v.has('doc_meta') ? all(v.db, `SELECT DISTINCT m.file, m.date, m.title, m.kind FROM doc_meta m LEFT JOIN doc_facts f ON f.file = m.file
        WHERE m.copy_of IS NULL AND m.kind NOT IN ('invoice', 'blank form') AND (${like("coalesce(m.title,'')")} OR ${like("coalesce(f.text,'')")}) ORDER BY m.date DESC`, ...args, ...args) : [];
    const metrics = (JSON.parse(c.metrics || '[]') as string[]).filter(id => known.has(id)).map(id => ({ id, label: known.get(id)!.label }));
    return { name: c.name, since: c.since, status: c.status, state: c.state ?? 'active', basis: c.basis ?? (c.reported ? 'reported' : 'documented'), events: events.slice(0, 12), eventCount: events.length, documents: docs.slice(0, 12), documentCount: docs.length, metrics };
  });
  const order: Record<string, number> = { active: 0, watch: 1, past: 2 };
  conditions.sort((a, b) => (order[a.state] ?? 3) - (order[b.state] ?? 3));
  // medicines and treatments still running: no end date, or ending at the latest data
  const current = !v.has('treatments') ? [] : all(v.db, "SELECT name, grp, start, end, start_approx, basis FROM treatments WHERE kind='span' AND start IS NOT NULL AND (end IS NULL OR end >= ?) ORDER BY start DESC", recent)
    .map(t => ({ name: t.name, group: t.grp, since: t.start, approx: !!t.start_approx, basis: t.basis === 'reported' ? 'reported' : t.basis === 'device' ? 'device' : 'documented' }));
  return { conditions, current };
}

// Builds the app's cache from a vault database: a metric catalogue and one summary row per metric per day.
// The vault is only ever read. The cache lives outside the vault and is rebuilt when the vault file changes.
import { DatabaseSync } from 'node:sqlite';
import { APPLE_SKIP, CPAP_STR, appleInfo, type Metric } from './catalog.ts';

type Row = Record<string, any>;
const CACHE_VERSION = 3;

export function cacheIsCurrent(cache: DatabaseSync, stamp: string): boolean {
  try {
    const r = cache.prepare("SELECT value FROM meta WHERE key='stamp'").get() as Row | undefined;
    return r?.value === `${CACHE_VERSION}:${stamp}`;
  } catch { return false; }
}

export function buildCache(vault: DatabaseSync, cache: DatabaseSync, stamp: string, log = console.log) {
  const t0 = Date.now();
  cache.exec(`
    DROP TABLE IF EXISTS meta; DROP TABLE IF EXISTS metrics; DROP TABLE IF EXISTS daily; DROP TABLE IF EXISTS points;
    CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE metrics (id TEXT PRIMARY KEY, label TEXT, grp TEXT, unit TEXT, kind TEXT, agg TEXT, source TEXT, decimals INTEGER, first TEXT, last TEXT, n INTEGER);
    CREATE TABLE daily (metric TEXT, day TEXT, value REAL, lo REAL, hi REAL, n INTEGER, PRIMARY KEY (metric, day)) WITHOUT ROWID;
    CREATE TABLE points (metric TEXT, date TEXT, value REAL, ref_low REAL, ref_high REAL, flag TEXT, raw TEXT, source_file TEXT, result_id INTEGER);
  `);
  const insM = cache.prepare('INSERT OR REPLACE INTO metrics VALUES (?,?,?,?,?,?,?,?,?,?,?)');
  const insD = cache.prepare('INSERT OR REPLACE INTO daily VALUES (?,?,?,?,?,?)');
  const insP = cache.prepare('INSERT INTO points VALUES (?,?,?,?,?,?,?,?,?)');
  const has = (t: string) => !!vault.prepare("SELECT 1 FROM sqlite_master WHERE name=?").get(t);
  cache.exec('BEGIN');
  const metrics: Metric[] = [];
  const addDaily = (m: Metric, rows: { day: string; value: number; lo?: number | null; hi?: number | null; n?: number }[]) => {
    if (!rows.length) return;
    for (const r of rows) insD.run(m.id, r.day, r.value, r.lo ?? null, r.hi ?? null, r.n ?? 1);
    m.first = rows[0].day; m.last = rows[rows.length - 1].day; m.n = rows.length; metrics.push(m);
  };

  // Apple Health quantities. Sums pick, per day, the source with the largest total, so a phone and a watch
  // counting the same steps are not added together.
  if (has('records')) {
    const types = vault.prepare(`SELECT type, unit FROM records WHERE value IS NOT NULL AND corr_id IS NULL AND type NOT LIKE 'SleepAnalysis%' GROUP BY type, unit HAVING count(*) > 0`).all() as Row[];
    for (const { type, unit } of types) {
      if (APPLE_SKIP.has(type)) continue;
      const info = appleInfo(type, unit);
      const s = info.scale;
      const m: Metric = { id: `apple:${type}`, label: info.label, group: info.group, unit: info.unit, kind: 'daily', agg: info.agg, source: 'Apple Health', decimals: info.decimals };
      const rows = info.agg === 'sum'
        ? (vault.prepare(`SELECT day, max(total) AS value, NULL AS lo, NULL AS hi, sum(n) AS n FROM (
              SELECT substr(start,1,10) AS day, source, sum(value) AS total, count(*) AS n FROM records
              WHERE type=? AND unit=? AND value IS NOT NULL AND corr_id IS NULL GROUP BY day, source) GROUP BY day ORDER BY day`).all(type, unit) as Row[])
        : (vault.prepare(`SELECT substr(start,1,10) AS day, avg(value) AS value, min(value) AS lo, max(value) AS hi, count(*) AS n FROM records
              WHERE type=? AND unit=? AND value IS NOT NULL AND corr_id IS NULL GROUP BY day ORDER BY day`).all(type, unit) as Row[]);
      addDaily(m, rows.map(r => ({ day: r.day, value: r.value * s, lo: r.lo == null ? null : r.lo * s, hi: r.hi == null ? null : r.hi * s, n: r.n })));
    }
    // Sleep, per night (a night is dated by the evening it starts). Per night, the source that recorded the most sleep wins.
    const stages = vault.prepare(`SELECT source, replace(value_text,'SleepAnalysis','') AS stage, start_utc, end_utc, start FROM records WHERE type='SleepAnalysis' AND end_utc > start_utc`).all() as Row[];
    const nights = new Map<string, Map<string, Record<string, number>>>();
    for (const r of stages) {
      const local = new Date(Date.parse(r.start.replace(' ', 'T') + 'Z') - 12 * 3600e3).toISOString().slice(0, 10);
      const bySrc = nights.get(local) ?? new Map(); nights.set(local, bySrc);
      const acc = bySrc.get(r.source) ?? {}; bySrc.set(r.source, acc);
      acc[r.stage] = (acc[r.stage] ?? 0) + (r.end_utc - r.start_utc) / 60;
    }
    const sleepRows: Record<string, { day: string; value: number }[]> = { asleep: [], deep: [], rem: [], core: [], awake: [] };
    for (const day of [...nights.keys()].sort()) {
      let best: Record<string, number> | null = null, bestAsleep = 0;
      for (const acc of nights.get(day)!.values()) {
        const asleep = Object.entries(acc).filter(([k]) => k.startsWith('Asleep')).reduce((a, [, v]) => a + v, 0);
        if (asleep > bestAsleep) { bestAsleep = asleep; best = acc; }
      }
      if (!best || bestAsleep < 60) continue;
      sleepRows.asleep.push({ day, value: bestAsleep / 60 });
      for (const [k, key] of [['AsleepDeep', 'deep'], ['AsleepREM', 'rem'], ['AsleepCore', 'core'], ['Awake', 'awake']] as const)
        if (best[k] != null) sleepRows[key].push({ day, value: best[k] / (key === 'awake' ? 1 : 60) });
    }
    const sl = (id: string, label: string, unit: string, decimals: number) => ({ id: `sleep:${id}`, label, group: 'Sleep', unit, kind: 'daily' as const, agg: 'sum' as const, source: 'Watch or sleep app', decimals });
    addDaily(sl('asleep', 'Time asleep', 'h', 1), sleepRows.asleep);
    addDaily(sl('deep', 'Deep sleep', 'h', 1), sleepRows.deep);
    addDaily(sl('rem', 'REM sleep', 'h', 1), sleepRows.rem);
    addDaily(sl('core', 'Core sleep', 'h', 1), sleepRows.core);
    addDaily(sl('awake', 'Awake during the night', 'min', 0), sleepRows.awake);
  }

  // CPAP: nightly mask time and events, from the machine's own sessions and event log.
  if (has('cpap_sessions')) {
    const rows = vault.prepare(`SELECT night AS day, mask_minutes, central, obstructive, hypopnea, apnea_unclassified FROM cpap_nights WHERE mask_minutes > 0 ORDER BY night`).all() as Row[];
    const cp = (id: string, label: string, unit: string, decimals: number, agg: 'sum' | 'mean' = 'sum') => ({ id: `cpap:${id}`, label, group: 'Sleep apnea', unit, kind: 'daily' as const, agg, source: 'CPAP machine', decimals });
    addDaily(cp('hours', 'Hours on the mask', 'h', 1), rows.map(r => ({ day: r.day, value: r.mask_minutes / 60 })));
    const usable = rows.filter(r => r.mask_minutes >= 30);
    addDaily(cp('ahi', 'Events per hour on the mask (AHI)', 'events/h', 1, 'mean'), usable.map(r => ({ day: r.day, value: (r.central + r.obstructive + r.hypopnea + r.apnea_unclassified) / (r.mask_minutes / 60) })));
    addDaily(cp('central', 'Central apneas per hour', 'events/h', 1, 'mean'), usable.map(r => ({ day: r.day, value: r.central / (r.mask_minutes / 60) })));
    addDaily(cp('obstructive', 'Obstructive apneas per hour', 'events/h', 1, 'mean'), usable.map(r => ({ day: r.day, value: r.obstructive / (r.mask_minutes / 60) })));
  }
  if (has('cpap_str')) {
    for (const [sig, info] of Object.entries(CPAP_STR)) {
      const rows = vault.prepare(`SELECT s.date AS day, s.value FROM cpap_str s JOIN cpap_str d ON d.date=s.date AND d.signal='Duration' AND d.idx=0 AND d.value>0
          WHERE s.signal=? AND s.idx=0 ORDER BY s.date`).all(sig) as Row[];
      addDaily({ id: `cpap:${sig}`, label: info.label, group: 'Sleep apnea', unit: info.unit, kind: 'daily', agg: 'mean', source: 'CPAP machine daily summary', decimals: info.decimals },
        rows.map(r => ({ day: r.day, value: r.value * (info.scale ?? 1) })));
    }
  }

  // Lab results: every numeric value, kept as individual points with the range printed on its report.
  if (has('results')) {
    const grp = new Map<string, string>();
    if (has('labs')) for (const r of vault.prepare('SELECT DISTINCT test_key, grp FROM labs WHERE grp IS NOT NULL').all() as Row[]) grp.set(r.test_key, r.grp);
    const rows = vault.prepare(`SELECT id, date, test, test_key, panel, unit, value_num, ref_low, ref_high, flag, raw, source_file, source FROM results
        WHERE value_num IS NOT NULL AND date IS NOT NULL ORDER BY date`).all() as Row[];
    const by = new Map<string, Row[]>();
    for (const r of rows) {
      const key = r.test_key ? `lab:${r.test_key}` : `lab:${(r.test as string).toLowerCase().replace(/[^a-z0-9áéíóúñ]+/g, '-').replace(/^-|-$/g, '')}`;
      (by.get(key) ?? by.set(key, []).get(key)!).push(r);
    }
    for (const [id, rs] of by) {
      const last = rs[rs.length - 1];
      const calc = rs.every(r => r.source === 'calculated');
      const m: Metric = { id, label: last.test, group: grp.get(last.test_key) ?? last.panel ?? 'Other tests', unit: last.unit ?? '', kind: 'points', agg: 'mean',
        source: calc ? 'Calculated from lab results' : 'Lab reports', decimals: decimalsOf(rs.map(r => r.value_num)) };
      for (const r of rs) insP.run(id, r.date, r.value_num, r.ref_low, r.ref_high, r.flag ?? flagOf(r.value_num, r.ref_low, r.ref_high), r.raw, r.source_file, r.id);
      m.first = rs[0].date; m.last = last.date; m.n = rs.length; metrics.push(m);
    }
  }

  for (const m of metrics) insM.run(m.id, m.label, m.group, m.unit, m.kind, m.agg, m.source, m.decimals, m.first ?? null, m.last ?? null, m.n ?? 0);
  cache.prepare("INSERT INTO meta VALUES ('stamp', ?)").run(`${CACHE_VERSION}:${stamp}`);
  cache.prepare("INSERT INTO meta VALUES ('built', ?)").run(new Date().toISOString());
  cache.exec('COMMIT');
  cache.exec('CREATE INDEX ix_points ON points(metric, date)');
  log(`cache built: ${metrics.length} measures in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}

function flagOf(v: number, lo: number | null, hi: number | null) {
  return hi != null && v > hi ? 'high' : lo != null && v < lo ? 'low' : null;
}
function decimalsOf(vals: number[]) {
  let d = 0;
  for (const v of vals) { const s = String(v); const i = s.indexOf('.'); if (i >= 0) d = Math.max(d, Math.min(3, s.length - i - 1)); }
  return d;
}

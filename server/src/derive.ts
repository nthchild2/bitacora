// Builds the app's cache from a vault database: a metric catalogue and one summary row per metric per day.
// The vault is only ever read. The cache lives outside the vault and is rebuilt when the vault file changes.
import { DatabaseSync } from 'node:sqlite';
import { sleepNights } from './nights.ts';
import { APPLE_DETAILS, APPLE_EVENTS, APPLE_SKIP, CPAP_STR, FIT_DAILY, FIT_DAILY_SKIP, FIT_READINGS, FIT_SUFFIX, appleInfo, type FitInfo, type Metric } from './catalog.ts';

type Row = Record<string, any>;
const CACHE_VERSION = 14;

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
    // Records that mark something happening and carry no number (an hour stood, a hand wash, a sound alert): how many a day, or how many minutes.
    for (const { type } of vault.prepare(`SELECT type FROM records WHERE type NOT LIKE 'SleepAnalysis%' GROUP BY type HAVING count(value) = 0`).all() as Row[]) {
      const e = APPLE_EVENTS[type] ?? { label: appleInfo(type, '').label, group: 'Other', unit: 'times', how: 'count' as const };
      const rows = vault.prepare(`SELECT substr(start,1,10) AS day, ${e.how === 'minutes' ? 'sum(end_utc - start_utc) / 60.0' : 'count(*)'} AS value, count(*) AS n FROM records
          WHERE type=? ${e.only ? 'AND value_text=?' : ''} GROUP BY day ORDER BY day`).all(...(e.only ? [type, e.only] : [type])) as Row[];
      addDaily({ id: `apple:${type}`, label: e.label, group: e.group, unit: e.unit, kind: 'daily', agg: 'sum', source: 'Apple Health', decimals: 0 }, rows.map(r => ({ day: r.day, value: r.value, n: r.n })));
    }
    // Numbers a reading carries beside its own value: the air pressure when blood oxygen was read, the brightest light met outdoors.
    if (has('record_meta')) for (const d of APPLE_DETAILS) {
      const rows = vault.prepare(`SELECT substr(r.start,1,10) AS day, ${d.agg === 'max' ? 'max' : 'avg'}(CAST(m.value AS REAL)) AS value, min(CAST(m.value AS REAL)) AS lo, max(CAST(m.value AS REAL)) AS hi, count(*) AS n
          FROM record_meta m JOIN records r ON r.id = m.record_id WHERE m.key=? GROUP BY day ORDER BY day`).all(d.key) as Row[];
      addDaily({ id: `apple:detail:${d.id}`, label: d.label, group: d.group, unit: d.unit, kind: 'daily', agg: 'mean', source: 'Apple Health', decimals: d.decimals }, rows.map(r => ({ day: r.day, value: r.value, lo: r.lo, hi: r.hi, n: r.n })));
    }
    // Sleep, per night (a night is dated by the evening it starts, and sleep still going at noon stays with it: nights.ts). Per night, the
    // source that recorded the most sleep wins.
    const stages = vault.prepare(`SELECT source, replace(value_text,'SleepAnalysis','') AS stage, start_utc, end_utc, start FROM records WHERE type='SleepAnalysis' AND end_utc > start_utc AND value_text <> 'SleepAnalysisInBed'`).all() as Row[];
    const nightOfStage = sleepNights(stages.map(r => ({ source: r.source, start: r.start, a: r.start_utc, b: r.end_utc })));
    const nights = new Map<string, Map<string, Record<string, number>>>();
    for (const [i, r] of stages.entries()) {
      const local = nightOfStage[i];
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
    // Time spent at the highest pressure the machine was allowed to give, on nights in automatic mode. A night before the first setting on record is left out: its limit is not known.
    if (has('cpap_pld') && has('cpap_str')) {
      const set = (sig: string) => vault.prepare("SELECT date, value FROM cpap_str WHERE signal=? AND idx=0 AND value >= 0 ORDER BY date").all(sig) as Row[];
      const at = (rows: Row[], d: string) => { let x: Row | undefined; for (const r of rows) { if (r.date > d) break; x = r; } return x?.value as number | undefined; };
      const modes = set('Mode'), maxes = set('S.AS.MaxPress'), mins = new Map(rows.map(r => [r.day as string, r.mask_minutes as number]));
      const out: { day: string; value: number }[] = [];
      for (const limit of new Set(maxes.map(r => r.value as number))) {
        for (const r of vault.prepare(`SELECT s.night AS day, 1.0 * sum(p.Press >= ?) / count(*) AS share FROM cpap_pld p JOIN cpap_sessions s ON s.id=p.session_id
            WHERE s.kind='PLD' AND p.Press IS NOT NULL GROUP BY s.night`).all(limit - 0.2) as Row[]) {
          if (at(maxes, r.day) === limit && Math.round(at(modes, r.day) ?? 0) > 0 && mins.has(r.day)) out.push({ day: r.day, value: r.share * mins.get(r.day)! });
        }
      }
      if (out.length) addDaily(cp('at_limit', "Minutes at the machine's pressure limit", 'min', 0), out.sort((a, b) => a.day.localeCompare(b.day)));
    }
  }
  if (has('cpap_str')) {
    for (const [sig, info] of Object.entries(CPAP_STR)) {
      const rows = vault.prepare(`SELECT s.date AS day, s.value FROM cpap_str s JOIN cpap_str d ON d.date=s.date AND d.signal='Duration' AND d.idx=0 AND d.value>0
          WHERE s.signal=? AND s.idx=0 ORDER BY s.date`).all(sig) as Row[];
      addDaily({ id: `cpap:${sig}`, label: info.label, group: 'Sleep apnea', unit: info.unit, kind: 'daily', agg: 'mean', source: 'CPAP machine daily summary', decimals: info.decimals },
        rows.map(r => ({ day: r.day, value: r.value * (info.scale ?? 1) })));
    }
  }

  // Google Fit. Fit files one reading under several sources, so each measure is taken from one of them and never added across.
  const fit = (i: FitInfo, source: string): Metric => ({ id: `fit:${i.id}`, label: i.label + FIT_SUFFIX, group: i.group, unit: i.unit, kind: 'daily', agg: i.agg, source, decimals: i.decimals });
  // Totals come from Fit's own daily summary: most steps and distance were counted by phone sensors whose readings an export does not include.
  if (has('fit_daily')) {
    const cols = new Map<string, Map<string, number>>();
    for (const r of vault.prepare('SELECT day, metric, value FROM fit_daily ORDER BY day').all() as Row[]) (cols.get(r.metric) ?? cols.set(r.metric, new Map()).get(r.metric)!).set(r.day, r.value);
    const done = new Set<string>();
    for (const name of cols.keys()) {
      if (FIT_DAILY_SKIP.test(name)) continue;
      const tri = /^(Average|Min|Max) (.+?)(?: \((.+)\))?$/.exec(name), dur = /^(.+) duration \(ms\)$/.exec(name), plain = /^(.+?)(?: \((.+)\))?$/.exec(name)!;
      const base = tri ? tri[2] : plain[1];
      if (done.has(base)) continue;
      done.add(base);
      const info: FitInfo = FIT_DAILY[base] ?? (dur
        ? { id: dur[1].toLowerCase().replace(/\W+/g, '_') + '_time', label: `${dur[1]} time`, group: 'Activity', unit: 'min', agg: 'sum', decimals: 0, scale: 1 / 60000 }
        : { id: base.toLowerCase().replace(/\W+/g, '_'), label: base[0].toUpperCase() + base.slice(1), group: 'Other', unit: (tri ? tri[3] : plain[2]) ?? '', agg: tri ? 'mean' : 'sum', decimals: 1 });
      const s = info.scale ?? 1, unit = tri?.[3] ? ` (${tri[3]})` : '';
      const mid = tri ? cols.get(`Average ${base}${unit}`) : cols.get(name), lo = tri ? cols.get(`Min ${base}${unit}`) : undefined, hi = tri ? cols.get(`Max ${base}${unit}`) : undefined;
      if (!mid || ![...mid.values()].some(x => x !== 0)) continue;   // a column that is zero every day has nothing to chart
      addDaily(fit(info, 'Google Fit daily summary'), [...mid].map(([day, value]) => ({ day, value: value * s, lo: lo?.has(day) ? lo.get(day)! * s : null, hi: hi?.has(day) ? hi.get(day)! * s : null })));
    }
  }
  // Heart and body measures come from the readings each app sent (stream 'raw'), which Fit's merged copies repeat.
  if (has('fit_samples')) {
    for (const i of FIT_READINGS) {
      const v = i.value ?? 'v1', s = i.scale ?? 1;
      const rows = vault.prepare(`SELECT substr(start,1,10) AS day, avg(${v}) AS value, min(${v}) AS lo, max(${v}) AS hi, count(*) AS n FROM fit_samples
          WHERE data_type=? AND stream='raw' AND ${v} IS NOT NULL GROUP BY day ORDER BY day`).all(i.type) as Row[];
      addDaily(fit(i, 'Readings sent to Google Fit'), rows.map(r => ({ day: r.day, value: r.value * s, lo: r.lo * s, hi: r.hi * s, n: r.n })));
    }
    // resting heart rate is worked out by Fit itself, so it only exists as one of Fit's own sources
    if (has('fit_sources')) {
      const rows = vault.prepare(`SELECT substr(start,1,10) AS day, avg(v1) AS value, min(v1) AS lo, max(v1) AS hi, count(*) AS n FROM fit_samples
          WHERE data_type='heart_rate.bpm' AND source_id IN (SELECT id FROM fit_sources WHERE detail LIKE 'resting_heart_rate%') AND v1 IS NOT NULL GROUP BY day ORDER BY day`).all() as Row[];
      addDaily(fit({ id: 'resting_heart_rate', label: 'Resting heart rate', group: 'Heart', unit: 'bpm', agg: 'mean', decimals: 0 }, 'Worked out by Google Fit'), rows.map(r => ({ day: r.day, value: r.value, lo: r.lo, hi: r.hi, n: r.n })));
    }
    // Sleep, per night (dated by the evening it starts). An app can send the same night more than once as it revises the stages, and Fit keeps
    // every version, overlapping. So each moment of the night takes its stage from the version sent last, and no minute is counted twice.
    // When two apps recorded the same night, the one with more sleep is used.
    const versioned = !!(vault.prepare('PRAGMA table_info(fit_samples)').all() as Row[]).find(c => c.name === 'modified_ms');
    const segs = new Map<string, Map<string, { a: number; b: number; stage: number; v: number }[]>>();
    const sent = vault.prepare(`SELECT origin, CAST(v1 AS INTEGER) AS stage, start, start_utc AS a, end_utc AS b, ${versioned ? 'modified_ms' : 'rowid'} AS v FROM fit_samples
        WHERE data_type='sleep.segment' AND stream='raw' AND end_utc > start_utc`).all() as Row[];
    const nightOfSent = sleepNights(sent.map(r => ({ source: r.origin, start: r.start, a: r.a, b: r.b })));
    sent.forEach((r, i) => {
      const night = nightOfSent[i];
      const byApp = segs.get(night) ?? segs.set(night, new Map()).get(night)!;
      (byApp.get(r.origin) ?? byApp.set(r.origin, []).get(r.origin)!).push({ a: r.a, b: r.b, stage: r.stage, v: Number(r.v) });
    });
    const nights = new Map<string, Map<string, Record<string, number>>>();
    for (const [night, byApp] of segs) {
      const out = new Map<string, Record<string, number>>(); nights.set(night, out);
      for (const [app, list] of byApp) {
        const cuts = [...new Set(list.flatMap(x => [x.a, x.b]))].sort((x, y) => x - y), acc: Record<string, number> = {};
        for (let i = 0; i + 1 < cuts.length; i++) {
          let top: { stage: number; v: number } | null = null;
          for (const x of list) if (x.a <= cuts[i] && x.b >= cuts[i + 1] && (!top || x.v > top.v)) top = x;
          if (top) acc[top.stage] = (acc[top.stage] ?? 0) + (cuts[i + 1] - cuts[i]) / 60;
        }
        out.set(app, acc);
      }
    }
    // Fit's stages: 1 awake, 2 asleep (no stage), 3 out of bed, 4 light, 5 deep, 6 REM
    const out: Record<string, { day: string; value: number }[]> = { asleep: [], light: [], deep: [], rem: [], awake: [] };
    for (const day of [...nights.keys()].sort()) {
      let best: Record<string, number> | null = null, most = 0;
      for (const acc of nights.get(day)!.values()) { const asleep = (acc[2] ?? 0) + (acc[4] ?? 0) + (acc[5] ?? 0) + (acc[6] ?? 0); if (asleep > most) { most = asleep; best = acc; } }
      if (!best || most < 60) continue;
      out.asleep.push({ day, value: most / 60 });
      for (const [stage, key] of [[4, 'light'], [5, 'deep'], [6, 'rem']] as const) if (best[stage] != null) out[key].push({ day, value: best[stage] / 60 });
      if (best[1] != null) out.awake.push({ day, value: best[1] });
    }
    const sl = (id: string, label: string, unit: string, decimals: number): FitInfo => ({ id: `sleep_${id}`, label, group: 'Sleep', unit, agg: 'sum', decimals });
    addDaily(fit(sl('asleep', 'Time asleep', 'h', 1), 'Sleep sent to Google Fit'), out.asleep);
    addDaily(fit(sl('light', 'Light sleep', 'h', 1), 'Sleep sent to Google Fit'), out.light);
    addDaily(fit(sl('deep', 'Deep sleep', 'h', 1), 'Sleep sent to Google Fit'), out.deep);
    addDaily(fit(sl('rem', 'REM sleep', 'h', 1), 'Sleep sent to Google Fit'), out.rem);
    addDaily(fit(sl('awake', 'Awake during the night', 'min', 0), 'Sleep sent to Google Fit'), out.awake);
  }

  // Health searches from a search history (the optional health-searches module): counts per day, a measure of worry, never of symptoms.
  if (has('worry_daily')) {
    const rows = vault.prepare('SELECT date, all_searches, health_searches, naming_serious_illness, health_searches_at_night FROM worry_daily WHERE date IS NOT NULL ORDER BY date').all() as Row[];
    const ws = (id: string, label: string, col: string) => addDaily({ id: `search:${id}`, label, group: 'Mind', unit: 'searches', kind: 'daily', agg: 'sum', source: 'Search history', decimals: 0 },
      rows.filter(r => r[col] != null).map(r => ({ day: r.date as string, value: r[col] as number })));
    ws('all', 'All searches', 'all_searches'); ws('health', 'Health searches', 'health_searches');
    ws('serious', 'Searches naming a serious illness', 'naming_serious_illness'); ws('health_night', 'Health searches at night', 'health_searches_at_night');
  }

  // Lab results: every numeric value, kept as individual points with the range printed on its report.
  if (has('results')) {
    // the lab catalogue's standard key, name and panel stand in for the printed ones wherever a result has them
    const std = (vault.prepare('PRAGMA table_info(results)').all() as Row[]).some(c => c.name === 'std_key');
    const rows = vault.prepare(`SELECT id, date, ${std ? 'coalesce(std_test, test) AS test, coalesce(std_key, test_key) AS test_key, coalesce(std_panel, panel) AS panel' : 'test, test_key, panel'},
        unit, value_num, ref_low, ref_high, flag, raw, source_file, source FROM results WHERE value_num IS NOT NULL AND date IS NOT NULL ORDER BY date`).all() as Row[];
    const by = new Map<string, Row[]>();
    for (const r of rows) {
      const key = r.test_key ? `lab:${r.test_key}` : `lab:${(r.test as string).toLowerCase().replace(/[^a-z0-9áéíóúñ]+/g, '-').replace(/^-|-$/g, '')}`;
      (by.get(key) ?? by.set(key, []).get(key)!).push(r);
    }
    // A figure the app works out from other results is sometimes also printed by the lab. Where the two agree on every draw they share,
    // they are one test: the lab's own figure is kept for the draws it printed, and the worked-out one fills the rest.
    const worked = (rs: Row[]) => rs.every(r => r.source === 'calculated');
    const near = (a: number, b: number) => Math.abs(a - b) <= 0.005 * Math.max(1, Math.abs(a), Math.abs(b));
    const groupOf = (r: Row) => r.panel ?? '';
    for (const [cid, crs] of [...by]) {
      if (!worked(crs)) continue;
      for (const [rid, rrs] of by) {
        if (rid === cid || worked(rrs) || (rrs[0].unit ?? '') !== (crs[0].unit ?? '') || groupOf(rrs[0]) !== groupOf(crs[0])) continue;
        const shared = rrs.filter(r => crs.some(c => c.date === r.date));
        if (!shared.length || !shared.every(r => crs.some(c => c.date === r.date && near(c.value_num, r.value_num)))) continue;
        const printed = new Set(rrs.map(r => r.date)), name = crs[crs.length - 1].test;
        // kept under the lab's own test, which is the one the rest of a vault refers to, with the plainer of the two names
        by.set(rid, [...crs.filter(c => !printed.has(c.date)), ...rrs.map(r => ({ ...r, test: name }) as Row)].sort((a, b) => a.date.localeCompare(b.date)));
        by.delete(cid);
        break;
      }
    }
    for (const [id, rs] of by) {
      const last = rs[rs.length - 1];
      const calc = rs.every(r => r.source === 'calculated'), part = !calc && rs.some(r => r.source === 'calculated');
      const m: Metric = { id, label: last.test, group: last.panel ?? 'Other tests', unit: last.unit ?? '', kind: 'points', agg: 'mean',
        source: calc ? 'Calculated from lab results' : part ? 'Lab reports, and calculated for draws the lab gave no figure' : 'Lab reports', decimals: decimalsOf(rs.map(r => r.value_num)) };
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

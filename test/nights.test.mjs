// Which night a stretch of sleep belongs to. A night runs from noon to noon and is dated by the day it starts, but sleep that is still
// going at noon stays with the night it began in, and so does whatever was recorded while it lasted. Each test builds a small vault.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openVault } from '../server/node_modules/vault-kit/dist/server/index.js';
import { sleep, sleepNight } from '../server/src/sleep.ts';
import { buildCache } from '../server/src/derive.ts';

const tmp = mkdtempSync(join(tmpdir(), 'bitacora-nights-'));
after(() => rmSync(tmp, { recursive: true, force: true }));

const utc = s => Date.parse(s.replace(' ', 'T') + 'Z') / 1000 + 6 * 3600;   // the person's clock is six hours behind UTC
let made = 0;
/** Writes a vault with what `fill` records and gives its path. Times are on the person's clock, as the vault keeps them. */
function vault(fill) {
  const path = join(tmp, `vault-${++made}.sqlite`), db = new DatabaseSync(path);
  db.exec(`CREATE TABLE records (id INTEGER PRIMARY KEY, type TEXT, source TEXT, source_version TEXT, device TEXT, unit TEXT,
      value REAL, value_text TEXT, start TEXT, end TEXT, tz TEXT, start_utc INTEGER, end_utc INTEGER, created TEXT, corr_id INTEGER, created_utc INTEGER)`);
  const record = db.prepare('INSERT INTO records (type, source, unit, value, value_text, start, end, start_utc, end_utc) VALUES (?,?,?,?,?,?,?,?,?)');
  const machine = () => db.exec(`CREATE TABLE IF NOT EXISTS cpap_sessions (id INTEGER PRIMARY KEY, night TEXT, file TEXT, kind TEXT, start TEXT, duration_s REAL, start_utc INTEGER);
      CREATE TABLE IF NOT EXISTS cpap_events (night TEXT, session_file TEXT, time TEXT, onset_s REAL, duration_s REAL, type TEXT, time_utc INTEGER)`);
  fill({
    stage: (stage, start, end) => record.run('SleepAnalysis', 'Watch', null, null, 'SleepAnalysis' + stage, start, end, utc(start), utc(end)),
    reading: (type, unit, value, at) => record.run(type, 'Watch', unit, value, null, at, at, utc(at), utc(at)),
    // a session on the mask, with the pressure the machine delivered through it when one is given
    mask: (start, minutes, press) => {
      machine();
      const id = db.prepare("INSERT INTO cpap_sessions (kind, start, duration_s, start_utc) VALUES ('PLD', ?, ?, ?)").run(start, minutes * 60, utc(start)).lastInsertRowid;
      if (press == null) return;
      db.exec('CREATE TABLE IF NOT EXISTS cpap_pld (session_id INTEGER, t REAL, time TEXT, MaskPress REAL, Press REAL, EprPress REAL, Leak REAL, RespRate REAL, TidVol REAL, MinVent REAL, Snore REAL, FlowLim REAL, time_utc INTEGER)');
      db.prepare('INSERT INTO cpap_pld (session_id, t, time, Press) VALUES (?, 0, ?, ?)').run(id, start, press);
    },
    event: (time, type, seconds) => { machine(); db.prepare('INSERT INTO cpap_events (time, type, duration_s, time_utc) VALUES (?, ?, ?, ?)').run(time, type, seconds, utc(time)); },
    // a stretch of sleep as an app sent it to Google Fit: stage 4 is light sleep, 6 is REM
    fit: (stage, start, end) => {
      db.exec(`CREATE TABLE IF NOT EXISTS fit_samples (data_type TEXT, stream TEXT, origin TEXT, source_id INTEGER, from_source_id INTEGER, start TEXT, end TEXT, tz TEXT,
          start_utc INTEGER, end_utc INTEGER, v1 REAL, v2 REAL, v3 REAL, v4 REAL, text TEXT, start_ns INTEGER, end_ns INTEGER, modified_ms INTEGER, raw_ns INTEGER)`);
      db.prepare("INSERT INTO fit_samples (data_type, stream, origin, start, end, start_utc, end_utc, v1, modified_ms) VALUES ('sleep.segment', 'raw', 'Sleep app', ?, ?, ?, ?, ?, 1)").run(start, end, utc(start), utc(end), stage);
    },
  });
  db.close();
  return path;
}
const open = path => openVault(path, { cacheDir: join(tmp, `cache-${made}`) });
/** A measure's value for each day, as the app's cache of daily summaries holds it. */
function daily(path, metric) {
  const db = new DatabaseSync(path, { readOnly: true }), cache = new DatabaseSync(':memory:');
  buildCache(db, cache, 'test', () => {});
  return cache.prepare('SELECT day, round(value, 2) AS value FROM daily WHERE metric=? ORDER BY day').all(metric).map(r => [r.day, r.value]);
}

// Asleep at 22:25 on Saturday 28 Nov 2026, still asleep at noon on Sunday, up at 15:01 after four minutes awake at 12:40.
// That is 855 minutes to 12:40 and 137 after 12:44: 992 minutes, or 16.53 hours.
const pastNoon = v => {
  v.stage('AsleepCore', '2026-11-28 22:25:00', '2026-11-29 11:58:00');
  v.stage('AsleepCore', '2026-11-29 11:58:00', '2026-11-29 12:40:00');
  v.stage('Awake', '2026-11-29 12:40:00', '2026-11-29 12:44:00');
  v.stage('AsleepREM', '2026-11-29 12:44:00', '2026-11-29 15:01:00');
};

test('sleep still going at noon stays with the night it began in', () => {
  const s = sleep(open(vault(pastNoon)));
  assert.deepEqual(s.nights.map(n => [n.d, n.asleep, n.rem]), [['2026-11-28', 992, 137]]);
  assert.deepEqual(s.nights[0].a, [[625, 1480], [1484, 1621]]);   // minutes after noon on the 28th: 22:25 to 12:40, then 12:44 to 15:01
});

test('back asleep within the hour is still the same night', () => {
  const s = sleep(open(vault(v => {
    v.stage('AsleepCore', '2026-11-10 23:00:00', '2026-11-11 11:40:00');
    v.stage('AsleepCore', '2026-11-11 12:20:00', '2026-11-11 13:30:00');   // 40 minutes later
  })));
  assert.deepEqual(s.nights.map(n => [n.d, n.asleep]), [['2026-11-10', 830]]);
});

test('sleep that starts after noon more than an hour after getting up is the next night', () => {
  const s = sleep(open(vault(v => {
    v.stage('AsleepCore', '2026-11-12 23:00:00', '2026-11-13 11:20:00');
    v.stage('AsleepCore', '2026-11-13 12:30:00', '2026-11-13 13:40:00');   // 70 minutes later: a nap
  })));
  assert.deepEqual(s.nights.map(n => [n.d, n.asleep]), [['2026-11-12', 740], ['2026-11-13', 70]]);
});

test('a blood oxygen reading taken while that sleep was still going counts as asleep', () => {
  const s = sleep(open(vault(v => {
    pastNoon(v);
    v.reading('OxygenSaturation', '%', 0.93, '2026-11-29 13:00:00');
    v.reading('OxygenSaturation', '%', 0.97, '2026-11-29 16:00:00');
  })));
  assert.deepEqual(s.spo2.hist, [{ value: 93, asleep: 1, awake: 0 }, { value: 97, asleep: 0, awake: 1 }]);
});

test('the mask put on while that sleep was still going belongs to the same night, and a later one to the next', () => {
  const s = sleep(open(vault(v => {
    pastNoon(v);
    v.mask('2026-11-28 22:20:00', 300);
    v.mask('2026-11-29 12:50:00', 60); v.event('2026-11-29 13:10:00', 'Hypopnea', 12);
    v.mask('2026-11-29 16:30:00', 45);
  })));
  assert.deepEqual(s.nights.map(n => [n.d, n.asleep, n.mask, n.ev]), [['2026-11-28', 992, 360, [0, 0, 1, 0]], ['2026-11-29', 0, 45, [0, 0, 0, 0]]]);
});

test('the night in detail runs to the end of the sleep, with the readings taken after noon', () => {
  const v = open(vault(v => { pastNoon(v); v.reading('HeartRate', 'count/min', 58, '2026-11-29 13:00:30'); }));
  const night = sleepNight(v, '2026-11-28');
  assert.deepEqual(night.stages.at(-1), [1484, 1621, 'AsleepREM']);
  assert.deepEqual(night.hr, [[1500, 58]]);
  assert.deepEqual(sleepNight(v, '2026-11-29').stages, []);
});

test('the night in detail shows the machine readings of that mask session, and the next night does not', () => {
  const v = open(vault(v => { pastNoon(v); v.mask('2026-11-28 22:20:00', 300, 6); v.mask('2026-11-29 12:50:00', 60, 9); v.mask('2026-11-29 16:30:00', 45, 7); }));
  const pressure = d => sleepNight(v, d).machine.map(r => [r[0], r[1]]);
  assert.deepEqual(pressure('2026-11-28'), [[620, 6], [1490, 9]]);   // 22:20, and 12:50 the next day
  assert.deepEqual(pressure('2026-11-29'), [[270, 7]]);             // 16:30
});

test('the daily time asleep counts that sleep as one night', () => {
  assert.deepEqual(daily(vault(pastNoon), 'sleep:asleep'), [['2026-11-28', 16.53]]);
});

test('sleep sent to Google Fit follows the same rule', () => {
  // 23:30 to 12:45 is 795 minutes, and 70 more from 12:50: 865 minutes, or 14.42 hours
  const path = vault(v => {
    v.fit(4, '2022-03-05 23:30:00', '2022-03-06 11:50:00');
    v.fit(4, '2022-03-06 11:50:00', '2022-03-06 12:45:00');
    v.fit(6, '2022-03-06 12:50:00', '2022-03-06 14:00:00');
  });
  assert.deepEqual(daily(path, 'fit:sleep_asleep'), [['2022-03-05', 14.42]]);
});

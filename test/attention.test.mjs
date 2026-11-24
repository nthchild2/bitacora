import { test } from 'node:test';
import assert from 'node:assert/strict';
import { labNotes } from '../server/src/attention-rules.ts';

const today = '2026-11-01';
// A point: [date, value, flag], range 40-100 unless given; flag null with no limits = unranged.
const pt = (date, value, flag, lo = 40, hi = 100) => ({ date, value, ref_low: lo, ref_high: hi, flag });
const unranged = (date, value) => ({ date, value, ref_low: null, ref_high: null, flag: null });
const lab = (id, group, points, extra = {}) => ({ id: 'lab:' + id, label: id.toUpperCase(), group, unit: 'mg/dL', decimals: 0, read: true, inputs: [], points, ...extra });
const lines = (tests, t = today) => labNotes(tests, t).notes.flatMap(n => n.lines);
const one = (tests, t = today) => { const l = lines(tests, t); assert.equal(l.length, 1); return l[0]; };

test('first needs two results out and 25% past the limit', () => {
  const l = one([lab('hdl', 'Lipids', [pt('2026-08-01', 30, 'low'), pt('2026-10-01', 29, 'low')])]);
  assert.equal(l.level, 'priority'); assert.equal(l.streak, 2); assert.equal(l.kind, 'out'); assert.equal(l.dir, 'low');
  assert.ok(Math.abs(l.distance - 0.275) < 1e-9);
  const b = one([lab('hdl', 'Lipids', [pt('2026-08-01', 41, null), pt('2026-10-01', 29, 'low')])]);
  assert.equal(b.level, 'follow'); assert.equal(b.streak, 1);
  const c = one([lab('hdl', 'Lipids', [pt('2026-08-01', 32, 'low'), pt('2026-10-01', 31, 'low')])]);
  assert.equal(c.level, 'follow'); assert.equal(c.streak, 2); assert.ok(Math.abs(c.distance - 0.225) < 1e-9);
});

test('a change of direction ends the streak', () => {
  const l = one([lab('x', 'G', [pt('2026-08-01', 150, 'high'), pt('2026-10-01', 20, 'low')])]);
  assert.equal(l.streak, 1); assert.equal(l.dir, 'low');
});

test('back in range only right after an out result', () => {
  const l = one([lab('x', 'G', [pt('2026-08-01', 150, 'high'), pt('2026-10-01', 60, null)])]);
  assert.equal(l.kind, 'back'); assert.equal(l.level, 'track'); assert.equal(l.outs, 1);
  assert.equal(lines([lab('x', 'G', [pt('2026-07-01', 150, 'high'), pt('2026-08-01', 60, null), pt('2026-10-01', 60, null)])]).length, 0);
  assert.equal(lines([lab('x', 'G', [pt('2026-10-01', 60, null)])]).length, 0);
  assert.equal(lines([lab('x', 'G', [pt('2026-07-01', 150, 'high'), pt('2026-08-01', 60, null)])]).length, 0); // 92 days
});

test('a result with no range is ignored', () => {
  const l = one([lab('x', 'G', [pt('2026-09-01', 150, 'high'), unranged('2026-10-01', 5)])]);
  assert.equal(l.date, '2026-09-01'); assert.equal(l.kind, 'out');
});

test('not rechecked after a year', () => {
  assert.equal(one([lab('x', 'G', [pt('2025-09-14', 150, 'high')])], '2026-11-22').months, 14);
  assert.equal(one([lab('x', 'G', [pt('2026-01-01', 150, 'high')])], '2026-11-22').months, null);
});

test('an index is left out when an input is newer', () => {
  const homa = lab('homa', 'Glucose', [pt('2025-09-14', 5, 'high', 0, 2.5)], { inputs: ['lab:insulin', 'lab:glucose'] });
  const insulin = lab('insulin', 'Glucose', [pt('2026-10-01', 60, null)]);
  const r = labNotes([homa, insulin], today);
  assert.equal(r.notes.length, 0);
  assert.equal(r.decisions.find(d => d.id === 'lab:homa').skipped, 'an input is newer');
  const r2 = labNotes([homa], today);
  assert.equal(r2.decisions[0].skipped, null); assert.equal(r2.notes.length, 1); assert.equal(r2.notes[0].lines[0].index, true);
});

test('a test marked not read is skipped', () => {
  const r = labNotes([lab('x', 'G', [pt('2026-10-01', 150, 'high')], { read: false })], today);
  assert.equal(r.notes.length, 0); assert.equal(r.decisions[0].skipped, 'not read');
  assert.equal(labNotes([lab('y', 'G', [unranged('2026-10-01', 1)])], today).decisions[0].skipped, 'no ranged result');
});

test('a limit of 0 is not far', () => {
  const l = one([lab('x', 'G', [pt('2026-09-01', 3, 'high', null, 0), pt('2026-10-01', 4, 'high', null, 0)])]);
  assert.equal(l.distance, 0); assert.equal(l.level, 'follow');
});

test('one note per panel, at its highest level', () => {
  const r = labNotes([
    lab('ldl', 'Lipids', [pt('2026-10-01', 150, 'high')], { label: 'LDL cholesterol' }),
    lab('hdl', 'Lipids', [pt('2026-08-01', 30, 'low'), pt('2026-10-01', 29, 'low')], { label: 'HDL cholesterol' }),
  ], today);
  assert.equal(r.notes.length, 1); assert.equal(r.notes[0].level, 'priority');
  assert.equal(r.notes[0].title, 'Lipids: HDL cholesterol low on the last 2 results, LDL cholesterol high');
});

test('two results on one date count once', () => {
  const l = one([lab('x', 'G', [pt('2026-08-01', 60, null), pt('2026-10-01', 150, 'high'), pt('2026-10-01', 160, 'high')])]);
  assert.equal(l.streak, 1); assert.equal(l.value, 160);
});

test('back in range: 90 days still counts, 91 does not', () => {
  const at = d => lines([lab('x', 'G', [pt('2026-06-01', 150, 'high'), pt(d, 60, null)])]);
  assert.equal(at('2026-08-03').length, 1); // exactly 90 days before 2026-11-01
  assert.equal(at('2026-08-02').length, 0); // 91 days
});

test('exactly 25% past the limit is first despite floating point', () => {
  const l = one([lab('x', 'G', [pt('2026-09-01', 1.0, 'high', 0.1, 0.8), pt('2026-10-01', 1.0, 'high', 0.1, 0.8)])]);
  assert.equal(l.streak, 2); assert.equal(l.level, 'priority');
});

test('not rechecked: 365 days is not yet, 366 is 12 months', () => {
  assert.equal(one([lab('x', 'G', [pt('2025-11-01', 150, 'high')])]).months, null); // 365
  assert.equal(one([lab('x', 'G', [pt('2025-10-31', 150, 'high')])]).months, 12); // 366
});

test('a result with an odd flag and no limits is ignored; a null flag with limits is in range', () => {
  const l = one([lab('x', 'G', [pt('2026-09-01', 150, 'high'), { date: '2026-10-01', value: 1, ref_low: null, ref_high: null, flag: 'abnormal' }])]);
  assert.equal(l.date, '2026-09-01'); assert.equal(l.streak, 1);
  assert.equal(lines([lab('y', 'G', [pt('2026-10-01', 150, null)])]).length, 0);
});

test('a newer result with no printed range counts as a recheck', () => {
  const l = one([lab('x', 'G', [pt('2024-06-01', 150, 'high'), unranged('2026-10-01', 5)])]);
  assert.equal(l.date, '2024-06-01'); assert.equal(l.months, null); assert.equal(l.unranged_since, '2026-10-01');
  // an unranged result older than the latest ranged one changes nothing
  const m = one([lab('x', 'G', [unranged('2024-01-01', 5), pt('2024-06-01', 150, 'high')])]);
  assert.equal(m.unranged_since, null); assert.ok(m.months >= 28);
  assert.equal(one([lab('x', 'G', [pt('2026-10-01', 150, 'high')])]).unranged_since, null);
});

test('a flag other than high or low is never judged, even with limits', () => {
  const l = one([lab('x', 'G', [pt('2026-08-01', 150, 'high'), { date: '2026-10-01', value: 160, ref_low: 40, ref_high: 100, flag: 'abnormal' }])]);
  assert.equal(l.kind, 'out'); assert.equal(l.date, '2026-08-01');
});

test('lines: out before back, then measured test before index, then distance largest first', () => {
  const r = labNotes([
    lab('back', 'G', [pt('2026-08-01', 150, 'high'), pt('2026-10-01', 60, null)]),
    lab('idx', 'G', [pt('2026-10-01', 400, 'high')], { inputs: ['lab:zzz'] }),
    lab('near', 'G', [pt('2026-10-01', 110, 'high')]),
    lab('far', 'G', [pt('2026-10-01', 130, 'high')]),
  ], today);
  assert.deepEqual(r.notes[0].lines.map(l => l.id), ['lab:far', 'lab:near', 'lab:idx', 'lab:back']);
});

test('notes: by level, then newest date first', () => {
  const r = labNotes([
    lab('a', 'Old', [pt('2026-08-01', 150, 'high')]),
    lab('b', 'New', [pt('2026-10-01', 150, 'high')]),
    lab('c', 'Strong', [pt('2026-08-01', 30, 'low'), pt('2026-09-01', 29, 'low')]),
  ], today);
  assert.deepEqual(r.notes.map(n => n.group), ['Strong', 'New', 'Old']);
});
